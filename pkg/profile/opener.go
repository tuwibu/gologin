package profile

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"time"

	"gologin/internal/gologin"
	"gologin/pkg/chrome"
	"gologin/pkg/config"
	"gologin/pkg/proxy"
	"gologin/pkg/store"
	"gologin/pkg/system"
)

// ErrProxyDead means the geo lookup through the profile's proxy failed. The
// launch is refused: falling back to the machine's own IP/timezone would leak
// the real identity behind a profile that was meant to be proxied.
var ErrProxyDead = errors.New("proxy die")

const (
	geoTimeout = 10 * time.Second
	// preLaunchQuiesceTimeout bounds the wait for a just-closed browser's
	// children to release profile files before sanitize runs.
	preLaunchQuiesceTimeout = 5 * time.Second
)

// OpenerDeps are the collaborators of an Opener.
type OpenerDeps struct {
	Store    *store.Store
	Resolver *chrome.BinaryResolver
	Paths    config.Paths
	RAMGate  *system.RAMGate // nil = skip RAM check
}

// Opener turns a stored profile into a running Orbita process.
type Opener struct {
	store    *store.Store
	resolver *chrome.BinaryResolver
	paths    config.Paths
	ramGate  *system.RAMGate

	// Seams for tests; production uses the real lookup and launcher.
	fetchGeo func(ctx context.Context, info *proxy.ProxyInfo, timeout time.Duration) (*proxy.GeoInfo, error)
	launch   func(ctx context.Context, chromePath string, args chrome.ChromeArgs) (*chrome.LaunchResult, error)
}

func NewOpener(deps OpenerDeps) *Opener {
	return &Opener{
		store:    deps.Store,
		resolver: deps.Resolver,
		paths:    deps.Paths,
		ramGate:  deps.RAMGate,
		fetchGeo: proxy.FetchGeoInfo,
		launch: func(ctx context.Context, chromePath string, args chrome.ChromeArgs) (*chrome.LaunchResult, error) {
			return chrome.NewLauncher(chromePath).Launch(ctx, args)
		},
	}
}

// Open: RAM gate → load → proxy → resolve binary (pin version) → geo →
// BuildConfig → sanitize → Prepare → launch → touch. setStatus reports the
// downloading/loading transitions while the binary is fetched.
func (o *Opener) Open(ctx context.Context, id int64, opts OpenOptions, setStatus func(Status)) (*launched, error) {
	if o.ramGate != nil {
		if err := o.ramGate.Check(); err != nil {
			return nil, fmt.Errorf("RAM gate: %w", err)
		}
	}

	p, err := o.store.GetProfile(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("load profile %d: %w", id, err)
	}
	if p.DeletedAt != nil {
		return nil, fmt.Errorf("profile %d is in the trash", id)
	}
	profileDir, err := profileDirFor(o.paths, p.GLID)
	if err != nil {
		return nil, err
	}

	proxyInfo, err := o.pickProxyInfo(ctx, p, opts)
	if err != nil {
		return nil, fmt.Errorf("resolve proxy for profile %d: %w", id, err)
	}
	// A proxy that resolved to no address must not silently become "direct".
	if proxyInfo != nil && proxyInfo.Address == "" {
		return nil, fmt.Errorf("%w: proxy has no address", ErrProxyDead)
	}

	bin, err := o.resolveBinary(ctx, p, setStatus)
	if err != nil {
		return nil, err
	}

	geo, err := o.fetchGeo(ctx, proxyInfo, geoTimeout)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if proxyInfo != nil {
			return nil, fmt.Errorf("%w: %v", ErrProxyDead, err)
		}
		return nil, fmt.Errorf("geo lookup: %w", err)
	}

	userID, err := o.store.EnsureLocalUserID(ctx)
	if err != nil {
		return nil, fmt.Errorf("local user id: %w", err)
	}

	if err := prepareProfileDir(profileDir); err != nil {
		return nil, err
	}

	prep, err := prepareGologin(LaunchSpec{
		Profile:    p,
		Version:    bin.Version,
		Proxy:      proxyInfo,
		Geo:        geo,
		UserID:     userID,
		ProfileDir: profileDir,
	})
	if err != nil {
		return nil, fmt.Errorf("configure profile %d: %w", id, err)
	}
	// Until the browser is up the kit's service registration is ours to drop.
	launchedOK := false
	defer func() {
		if !launchedOK {
			prep.Cleanup()
		}
	}()

	args := chrome.ChromeArgs{UserDataDir: profileDir, Extra: prep.ExtraFlags}
	// Orbita >=147 gets --proxy-server from the kit's flags; older builds take
	// it here (credentials travel in the Preferences proxy block).
	if gologin.MajorVersion(bin.Version) < 147 {
		args.ProxyServer = formatProxyServer(proxyInfo)
	}
	res, err := o.launch(ctx, bin.Path, args)
	if err != nil {
		return nil, fmt.Errorf("launch orbita for profile %d: %w", id, err)
	}
	launchedOK = true

	if err := o.store.TouchProfileOpened(context.WithoutCancel(ctx), id); err != nil {
		log.Printf("[profile] %d touch last_opened_at: %v", id, err)
	}
	return &launched{PID: res.PID, Version: bin.Version, Wait: res.Cmd.Wait, Job: res.Job, Cleanup: prep.Cleanup}, nil
}

// resolveBinary picks the profile's pinned version (newest when unpinned),
// installs it if missing, and pins a freshly chosen version so the profile's
// user agent stays stable across launches.
func (o *Opener) resolveBinary(ctx context.Context, p store.Profile, setStatus func(Status)) (*chrome.ResolvedBinary, error) {
	version := p.BrowserVersion
	if version == "" {
		items, err := o.resolver.ListVersions(ctx)
		if err != nil {
			return nil, fmt.Errorf("list browser versions: %w", err)
		}
		if len(items) == 0 {
			return nil, errors.New("no browser version available")
		}
		version = items[0].Version
	}

	installed, err := o.resolver.ListInstalled()
	if err != nil {
		return nil, fmt.Errorf("list installed browsers: %w", err)
	}
	downloading := !slices.Contains(installed, version)
	if downloading && setStatus != nil {
		setStatus(StatusDownloading)
	}
	bin, err := o.resolver.Resolve(ctx, version)
	if err != nil {
		return nil, fmt.Errorf("resolve browser %s: %w", version, err)
	}
	if downloading && setStatus != nil {
		setStatus(StatusLoading)
	}

	if p.BrowserVersion == "" {
		v := bin.Version
		if err := o.store.UpdateProfile(ctx, p.ID, store.ProfilePatch{BrowserVersion: &v}); err != nil {
			return nil, fmt.Errorf("pin browser version: %w", err)
		}
	}
	return bin, nil
}

// pickProxyInfo: launch override > saved proxy (proxy_id) > proxy_str > none.
func (o *Opener) pickProxyInfo(ctx context.Context, p store.Profile, opts OpenOptions) (*proxy.ProxyInfo, error) {
	if opts.ProxyOverride != "" {
		info, err := proxy.ParseProxy(opts.ProxyOverride)
		if err != nil {
			return nil, fmt.Errorf("parse proxy override: %w", err)
		}
		return &info, nil
	}
	if p.ProxyID != nil && *p.ProxyID != 0 {
		px, err := o.store.GetProxy(ctx, *p.ProxyID)
		if err != nil {
			return nil, fmt.Errorf("load proxy %d: %w", *p.ProxyID, err)
		}
		if err := proxy.ValidateAddress(px.Address); err != nil {
			return nil, fmt.Errorf("saved proxy %d: %w", *p.ProxyID, err)
		}
		scheme := px.Scheme
		if scheme == "" {
			scheme = proxy.SchemeHTTP
		}
		return &proxy.ProxyInfo{Scheme: scheme, Address: px.Address, Username: px.Username, Password: px.Password}, nil
	}
	if p.ProxyStr != "" {
		info, err := proxy.ParseProxy(p.ProxyStr)
		if err != nil {
			return nil, fmt.Errorf("parse profile proxy_str: %w", err)
		}
		return &info, nil
	}
	return nil, nil
}

// formatProxyServer emits scheme://host:port for --proxy-server. Chrome
// ignores user:pass in this flag; legacy Orbita takes auth from Preferences.
func formatProxyServer(info *proxy.ProxyInfo) string {
	if info == nil || info.Address == "" {
		return ""
	}
	scheme := info.Scheme
	if scheme == "" {
		scheme = proxy.SchemeHTTP
	}
	return scheme + "://" + info.Address
}

// prepareProfileDir creates the user-data dir, or — when it exists from an
// earlier session — waits for leftover handles and prunes caches and stale
// lock files so a crashed previous run cannot block this one.
func prepareProfileDir(dir string) error {
	if _, err := os.Stat(dir); err == nil {
		if !waitForChromeQuiesce(dir, preLaunchQuiesceTimeout) {
			log.Printf("[profile] %s still has locked files; sanitizing anyway", dir)
		}
		if err := SanitizeProfile(dir); err != nil {
			log.Printf("[profile] sanitize %s: %v", dir, err)
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create profile dir %s: %w", dir, err)
	}
	return nil
}

// glIDPattern is the shape store.NewGLID produces (24 lowercase hex).
var glIDPattern = regexp.MustCompile(`^[0-9a-f]{24}$`)

// profileDirFor returns the profile's user-data dir, refusing any gl_id that
// is not a plain 24-hex id: the dir gets sanitized, so "" or ".." would aim
// that cleanup at the profiles root or the data root.
func profileDirFor(paths config.Paths, glID string) (string, error) {
	return ProfileDirFor(paths, glID)
}

// ProfileDirFor is the exported form of profileDirFor for callers outside the
// package that must delete a profile directory.
func ProfileDirFor(paths config.Paths, glID string) (string, error) {
	if !glIDPattern.MatchString(glID) {
		return "", fmt.Errorf("invalid profile gl_id %q", glID)
	}
	dir := paths.ProfileDir(glID)
	rel, err := filepath.Rel(paths.Profiles, dir)
	if err != nil || rel != glID {
		return "", fmt.Errorf("profile dir %s escapes %s", dir, paths.Profiles)
	}
	return dir, nil
}
