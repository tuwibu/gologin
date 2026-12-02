// Package config resolves the portable on-disk layout of the app.
package config

import (
	"fmt"
	"os"
	"path/filepath"
)

// BrowserFolderName is the on-disk slug for the Orbita browser builds.
const BrowserFolderName = "orbita_browser"

// Paths is the resolved data layout. Every field is an absolute path.
type Paths struct {
	Root     string // data root
	DB       string // app.db
	Profiles string
	Browsers string
	Temp     string
	Logs     string
}

// Resolve picks <exeDir>/data when writable, else %LOCALAPPDATA%\gologin\data,
// and creates the directory tree.
func Resolve() (Paths, error) {
	exe, err := os.Executable()
	if err != nil {
		return Paths{}, fmt.Errorf("config: locate executable: %w", err)
	}
	fallback := os.Getenv("LOCALAPPDATA")
	if fallback == "" {
		if fallback, err = os.UserCacheDir(); err != nil {
			return Paths{}, fmt.Errorf("config: no fallback data dir: %w", err)
		}
	}
	return resolveIn(filepath.Dir(exe), filepath.Join(fallback, "gologin", "data"))
}

// resolveIn is Resolve with the executable dir and fallback root injected.
func resolveIn(exeDir, fallbackRoot string) (Paths, error) {
	root := filepath.Join(exeDir, "data")
	if !writable(root) {
		root = fallbackRoot
		if !writable(root) {
			return Paths{}, fmt.Errorf("config: no writable data dir (tried %s and %s)", filepath.Join(exeDir, "data"), fallbackRoot)
		}
	}
	p := newPaths(root)
	for _, d := range []string{p.Profiles, p.Browsers, p.Temp, p.Logs} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return Paths{}, fmt.Errorf("config: create %s: %w", d, err)
		}
	}
	return p, nil
}

func newPaths(root string) Paths {
	return Paths{
		Root:     root,
		DB:       filepath.Join(root, "app.db"),
		Profiles: filepath.Join(root, "profiles"),
		Browsers: filepath.Join(root, "browsers"),
		Temp:     filepath.Join(root, "temp"),
		Logs:     filepath.Join(root, "logs"),
	}
}

// writable creates dir and proves a file can be written in it.
func writable(dir string) bool {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false
	}
	probe := filepath.Join(dir, ".probe")
	if err := os.WriteFile(probe, nil, 0o644); err != nil {
		return false
	}
	_ = os.Remove(probe)
	return true
}

// BrowserVersionDir is where one Orbita version is installed.
func (p Paths) BrowserVersionDir(version string) string {
	return filepath.Join(p.Browsers, BrowserFolderName, version)
}

// ProfileDir is the user-data dir of one GoLogin profile.
func (p Paths) ProfileDir(glID string) string {
	return filepath.Join(p.Profiles, glID)
}
