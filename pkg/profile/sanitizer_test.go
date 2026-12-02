package profile

import (
	"os"
	"path/filepath"
	"testing"
)

// Pre-launch cleanup clears crash locks and caches but must never cost the
// user their logins, cookies, storage, open tabs or extensions.
func TestSanitizeProfile_RemovesLocksAndCachesKeepsUserData(t *testing.T) {
	dir := t.TempDir()
	files := []string{
		"lockfile", "SingletonLock", "SingletonCookie", "SingletonSocket", "Local State",
		"Default/LOCK", "Default/Cookies", "Default/Network/Cookies", "Default/Login Data",
		"Default/Preferences", "Default/Local Storage/leveldb/LOCK", "Default/Local Storage/leveldb/000003.log",
		"Default/Sessions/Session_1", "Default/IndexedDB/x/blob", "Default/Extensions/abc/1/manifest.json",
		"Default/Extension State/LOCK", "Default/Service Worker/CacheStorage/k/index",
		"Default/Service Worker/Database/LOCK", "WidevineCdm/manifest.json",
		"Default/Cache/Cache_Data/data_0", "Default/Code Cache/js/index", "Default/GPUCache/data_0",
		"Default/DawnWebGPUCache/data_0", "GrShaderCache/data_0", "ShaderCache/data_0", "GraphiteDawnCache/data_0",
	}
	for _, f := range files {
		p := filepath.Join(dir, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if err := SanitizeProfile(dir); err != nil {
		t.Fatal(err)
	}

	kept := []string{
		"Local State", "Default/Cookies", "Default/Network/Cookies", "Default/Login Data", "Default/Preferences",
		"Default/Local Storage/leveldb/LOCK", "Default/Local Storage/leveldb/000003.log", "Default/Sessions/Session_1",
		"Default/IndexedDB/x/blob", "Default/Extensions/abc/1/manifest.json", "Default/Extension State/LOCK",
		"Default/Service Worker/CacheStorage/k/index", "Default/Service Worker/Database/LOCK", "WidevineCdm/manifest.json",
	}
	for _, f := range kept {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(f))); err != nil {
			t.Errorf("user data %s was removed", f)
		}
	}
	removed := []string{
		"lockfile", "SingletonLock", "SingletonCookie", "SingletonSocket", "Default/LOCK",
		"Default/Cache", "Default/Code Cache", "Default/GPUCache", "Default/DawnWebGPUCache",
		"GrShaderCache", "ShaderCache", "GraphiteDawnCache",
	}
	for _, f := range removed {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(f))); !os.IsNotExist(err) {
			t.Errorf("%s survived sanitize", f)
		}
	}
}
