package profile

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// crashLockFiles are the single-instance and leveldb lock files a crashed
// browser leaves behind; a stale one can make the next start refuse the
// profile or hand off to a process that no longer exists.
var crashLockFiles = map[string]bool{
	"lockfile":        true,
	"SingletonLock":   true,
	"SingletonCookie": true,
	"SingletonSocket": true,
	"LOCK":            true,
}

// cacheDirs are regenerable caches the browser rebuilds on next start.
var cacheDirs = map[string]bool{
	"Cache":         true,
	"Code Cache":    true,
	"GPUCache":      true,
	"ShaderCache":   true,
	"GrShaderCache": true,
}

// isCacheDir also matches the Dawn shader caches (DawnCache,
// DawnGraphiteCache, DawnWebGPUCache, GraphiteDawnCache, ...).
func isCacheDir(name string) bool {
	return cacheDirs[name] || (strings.Contains(name, "Dawn") && strings.HasSuffix(name, "Cache"))
}

// SanitizeProfile removes crash leftovers before a launch: lock files and
// regenerable caches, in the profile root and in Default/ only. It is a
// blacklist on purpose — everything else (cookies, logins, storage,
// sessions, extensions, Service Worker data incl. its CacheStorage) is user
// data and is never touched.
func SanitizeProfile(profileDir string) error {
	for _, dir := range []string{profileDir, filepath.Join(profileDir, "Default")} {
		entries, err := os.ReadDir(dir)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return fmt.Errorf("read %s: %w", dir, err)
		}
		for _, e := range entries {
			name := e.Name()
			drop := (!e.IsDir() && crashLockFiles[name]) || (e.IsDir() && isCacheDir(name))
			if !drop {
				continue
			}
			if err := os.RemoveAll(filepath.Join(dir, name)); err != nil {
				return fmt.Errorf("remove %s: %w", filepath.Join(dir, name), err)
			}
		}
	}
	return nil
}
