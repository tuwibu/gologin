package profile

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"gologin/pkg/chrome"
	"gologin/pkg/config"
	"gologin/pkg/proxy"
	"gologin/pkg/resource"
	"gologin/pkg/store"
)

type staticSource struct{ items []resource.BrowserItem }

func (s staticSource) BrowserVersions(context.Context) ([]resource.BrowserItem, error) {
	return s.items, nil
}

func (s staticSource) BrowserDownloadURL(context.Context, string) (string, int64, error) {
	return "", 0, errors.New("tests never download")
}

type openerFixture struct {
	opener   *Opener
	store    *store.Store
	launches int
}

// newOpenerFixture builds an opener on a temp store with the given browser
// versions already "installed", and a launch seam that only counts calls.
func newOpenerFixture(t *testing.T, installed ...string) *openerFixture {
	t.Helper()
	root := t.TempDir()
	paths := config.Paths{
		Root: root, Profiles: filepath.Join(root, "profiles"),
		Browsers: filepath.Join(root, "browsers"), Temp: filepath.Join(root, "temp"),
	}
	var items []resource.BrowserItem
	for _, v := range installed {
		dir := paths.BrowserVersionDir(v)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		os.WriteFile(filepath.Join(dir, "chrome.exe"), []byte("x"), 0o644)
		items = append(items, resource.BrowserItem{Version: v, FileKey: v})
	}
	st, err := store.Open(filepath.Join(root, "app.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })

	f := &openerFixture{store: st}
	f.opener = NewOpener(OpenerDeps{
		Store: st, Paths: paths,
		Resolver: chrome.NewBinaryResolver(paths, staticSource{items: items}),
	})
	f.opener.launch = func(context.Context, string, chrome.ChromeArgs) (*chrome.LaunchResult, error) {
		f.launches++
		return nil, errors.New("launch disabled in tests")
	}
	return f
}

func (f *openerFixture) createProfile(t *testing.T, p store.Profile) store.Profile {
	t.Helper()
	p.FpRaw = []byte(`{"navigator":{}}`)
	p.FpValue = []byte(`{}`)
	out, err := f.store.CreateProfile(context.Background(), p)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// A proxied profile whose proxy cannot be reached must not open at all —
// opening direct would expose the real IP and timezone.
func TestOpen_DeadProxyRefusesToLaunch(t *testing.T) {
	f := newOpenerFixture(t, "146.0.0.1")
	p := f.createProfile(t, store.Profile{Name: "a", BrowserVersion: "146.0.0.1", ProxyStr: "127.0.0.1:1"})

	_, err := f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil)
	if !errors.Is(err, ErrProxyDead) {
		t.Fatalf("err = %v, want ErrProxyDead", err)
	}
	if f.launches != 0 {
		t.Fatal("browser launched despite dead proxy")
	}
}

// Same rule for a saved SOCKS5 proxy: the geo lookup goes through SOCKS5 and
// its failure blocks the launch.
func TestOpen_DeadSocks5ProxyRefusesToLaunch(t *testing.T) {
	f := newOpenerFixture(t, "157.0.0.1")
	px, err := f.store.CreateProxy(context.Background(), store.Proxy{Scheme: "socks5", Address: "127.0.0.1:1", Username: "u", Password: "p"})
	if err != nil {
		t.Fatal(err)
	}
	p := f.createProfile(t, store.Profile{Name: "s", BrowserVersion: "157.0.0.1", ProxyID: &px.ID})

	_, err = f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil)
	if !errors.Is(err, ErrProxyDead) || f.launches != 0 {
		t.Fatalf("err = %v launches = %d, want ErrProxyDead and no launch", err, f.launches)
	}
}

// A profile created without a version opens on the newest build and keeps
// that build afterwards, so its user agent does not change between launches.
func TestOpen_PinsNewestVersionOnFirstOpen(t *testing.T) {
	f := newOpenerFixture(t, "146.0.0.2", "146.0.0.1")
	f.opener.fetchGeo = func(context.Context, *proxy.ProxyInfo, time.Duration) (*proxy.GeoInfo, error) {
		return &proxy.GeoInfo{Timezone: "Europe/Berlin", Lat: "52.5", Lon: "13.4", Query: "1.2.3.4"}, nil
	}
	p := f.createProfile(t, store.Profile{Name: "pin"})

	if _, err := f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil); err == nil {
		t.Fatal("expected the disabled launch to fail")
	}
	if f.launches != 1 {
		t.Fatalf("launches = %d, want 1", f.launches)
	}
	got, err := f.store.GetProfile(context.Background(), p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.BrowserVersion != "146.0.0.2" {
		t.Fatalf("pinned version = %q, want newest 146.0.0.2", got.BrowserVersion)
	}
}

// Proxy precedence: a per-launch override beats the saved proxy, which beats
// the free-text proxy_str.
func TestPickProxyInfo_Precedence(t *testing.T) {
	f := newOpenerFixture(t)
	ctx := context.Background()
	px, err := f.store.CreateProxy(ctx, store.Proxy{Scheme: "socks5", Address: "10.0.0.1:1080"})
	if err != nil {
		t.Fatal(err)
	}
	p := store.Profile{ProxyID: &px.ID, ProxyStr: "10.0.0.2:8080"}

	got, err := f.opener.pickProxyInfo(ctx, p, OpenOptions{})
	if err != nil || got.Address != "10.0.0.1:1080" || got.Scheme != "socks5" {
		t.Fatalf("saved proxy: got %+v, %v", got, err)
	}
	got, err = f.opener.pickProxyInfo(ctx, p, OpenOptions{ProxyOverride: "10.0.0.3:3128"})
	if err != nil || got.Address != "10.0.0.3:3128" {
		t.Fatalf("override: got %+v, %v", got, err)
	}
	got, err = f.opener.pickProxyInfo(ctx, store.Profile{ProxyStr: "10.0.0.2:8080"}, OpenOptions{})
	if err != nil || got.Address != "10.0.0.2:8080" {
		t.Fatalf("proxy_str: got %+v, %v", got, err)
	}
	if got, err := f.opener.pickProxyInfo(ctx, store.Profile{}, OpenOptions{}); err != nil || got != nil {
		t.Fatalf("no proxy: got %+v, %v", got, err)
	}
}

// Legacy orbita reads the proxy scheme from --proxy-server; a SOCKS5 proxy
// passed as http:// would leave the profile without network.
func TestFormatProxyServer_KeepsScheme(t *testing.T) {
	if got := formatProxyServer(&proxy.ProxyInfo{Scheme: "socks5", Address: "h:1"}); got != "socks5://h:1" {
		t.Fatalf("socks5 = %q", got)
	}
	if got := formatProxyServer(&proxy.ProxyInfo{Address: "h:1"}); got != "http://h:1" {
		t.Fatalf("default = %q", got)
	}
}

// A saved proxy row with no usable address must block the launch, not fall
// back to a direct connection from the real IP.
func TestOpen_SavedProxyWithoutAddressRefusesToLaunch(t *testing.T) {
	for _, addr := range []string{"", "host-only", "h:0"} {
		f := newOpenerFixture(t, "146.0.0.1")
		geoCalls := 0
		f.opener.fetchGeo = func(context.Context, *proxy.ProxyInfo, time.Duration) (*proxy.GeoInfo, error) {
			geoCalls++
			return &proxy.GeoInfo{Timezone: "UTC"}, nil
		}
		px, err := f.store.CreateProxy(context.Background(), store.Proxy{Address: addr})
		if err != nil {
			t.Fatal(err)
		}
		p := f.createProfile(t, store.Profile{Name: "x", BrowserVersion: "146.0.0.1", ProxyID: &px.ID})
		if _, err := f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil); err == nil {
			t.Fatalf("address %q: open succeeded", addr)
		}
		if f.launches != 0 || geoCalls != 0 {
			t.Fatalf("address %q: launches=%d geo=%d, want neither", addr, f.launches, geoCalls)
		}
	}
}

// Same for a free-text proxy whose host:port is missing.
func TestOpen_ProxyStrWithoutAddressRefusesToLaunch(t *testing.T) {
	f := newOpenerFixture(t, "146.0.0.1")
	p := f.createProfile(t, store.Profile{Name: "x", BrowserVersion: "146.0.0.1", ProxyStr: "socks5://u:p@"})
	if _, err := f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil); err == nil || f.launches != 0 {
		t.Fatalf("err = %v launches = %d, want refusal", err, f.launches)
	}
}

// The profile dir is sanitized before launch, so a malformed gl_id must never
// resolve to the profiles root or anything above it.
func TestOpen_MalformedGLIDNeverTouchesOtherDirs(t *testing.T) {
	for _, gl := range []string{"..", "../..", `..\x`} {
		f := newOpenerFixture(t, "146.0.0.1")
		canary := filepath.Join(f.opener.paths.Root, "GPUCache", "keep")
		os.MkdirAll(filepath.Dir(canary), 0o755)
		os.WriteFile(canary, []byte("x"), 0o644)
		other := filepath.Join(f.opener.paths.Profiles, "0123456789abcdef01234567", "lockfile")
		os.MkdirAll(filepath.Dir(other), 0o755)
		os.WriteFile(other, []byte("x"), 0o644)

		p := f.createProfile(t, store.Profile{GLID: gl, Name: "x", BrowserVersion: "146.0.0.1"})
		if _, err := f.opener.Open(context.Background(), p.ID, OpenOptions{}, nil); err == nil {
			t.Fatalf("gl_id %q: open succeeded", gl)
		}
		for _, path := range []string{canary, other} {
			if _, err := os.Stat(path); err != nil {
				t.Fatalf("gl_id %q: %s was removed", gl, path)
			}
		}
	}
	if _, err := profileDirFor(config.Paths{Profiles: "p"}, ""); err == nil {
		t.Fatal("empty gl_id accepted")
	}
}
