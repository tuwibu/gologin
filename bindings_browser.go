package main

import (
	"errors"
	"os"
	"sync"
	"time"

	"gologin/pkg/resource"
)

// versionsCacheTTL is how long the HDX version list is reused from RAM.
const versionsCacheTTL = 10 * time.Minute

type browserVersionCache struct {
	mu    sync.Mutex
	items []resource.BrowserItem
	at    time.Time
}

// BrowserVersion is one entry of ListBrowserVersions. Offline marks the
// fallback list built from installed builds when HDX could not be reached.
type BrowserVersion struct {
	Version   string `json:"version"`
	Installed bool   `json:"installed"`
	Offline   bool   `json:"offline"`
}

func (a *App) remoteVersions() ([]resource.BrowserItem, error) {
	c := &a.versions
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.items != nil && time.Since(c.at) < versionsCacheTTL {
		return c.items, nil
	}
	items, err := a.resolver.ListVersions(a.ctx)
	if err != nil {
		return nil, err
	}
	c.items, c.at = items, time.Now()
	return items, nil
}

// ListBrowserVersions lists downloadable versions newest first (cached 10 min).
// On a network error it returns the installed versions marked offline.
func (a *App) ListBrowserVersions() ([]BrowserVersion, error) {
	installed, err := a.ListInstalledBrowsers()
	if err != nil {
		return nil, err
	}
	have := map[string]bool{}
	for _, v := range installed {
		have[v] = true
	}
	items, err := a.remoteVersions()
	if err != nil {
		out := make([]BrowserVersion, 0, len(installed))
		for _, v := range installed {
			out = append(out, BrowserVersion{Version: v, Installed: true, Offline: true})
		}
		return out, nil
	}
	out := make([]BrowserVersion, 0, len(items))
	for _, it := range items {
		out = append(out, BrowserVersion{Version: it.Version, Installed: have[it.Version]})
	}
	return out, nil
}

// ListInstalledBrowsers returns the versions that exist on disk.
func (a *App) ListInstalledBrowsers() ([]string, error) {
	v, err := a.resolver.ListInstalled()
	if err != nil {
		return nil, friendlyError(err)
	}
	if v == nil {
		v = []string{}
	}
	return v, nil
}

// DownloadBrowser installs a version (no-op when present); progress arrives as "resource:*" events.
func (a *App) DownloadBrowser(version string) error {
	if err := validVersion(version); err != nil {
		return err
	}
	if _, err := a.resolver.Resolve(a.ctx, version); err != nil {
		return friendlyError(err)
	}
	return nil
}

// DeleteBrowser removes an installed version unless a running profile uses it.
func (a *App) DeleteBrowser(version string) error {
	if err := validVersion(version); err != nil {
		return err
	}
	for _, r := range a.running() {
		uses := r.Version == version
		if r.Version == "" { // still resolving its binary: version not pinned yet
			p, err := a.store.GetProfile(a.ctx, r.ID)
			uses = err != nil || p.BrowserVersion == "" || p.BrowserVersion == version
		}
		if uses {
			return errors.New("This browser version is in use by a running profile. Close it first.")
		}
	}
	if err := os.RemoveAll(a.paths.BrowserVersionDir(version)); err != nil {
		return errors.New("Could not delete the browser folder. Close any program using it and try again.")
	}
	return nil
}
