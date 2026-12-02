package gologin

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func readJSONFile(t *testing.T, path string) map[string]any {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	return m
}

func prefsPath(dir string) string { return filepath.Join(dir, "Default", "Preferences") }

func TestWriteOrbitaConfig_FileShape(t *testing.T) {
	dir := t.TempDir()
	cfg, _ := BuildOrbitaConfig(json.RawMessage(apiDummyRaw), "p", "u", "http://gologin.localhost:9")
	if err := WriteOrbitaConfig(dir, cfg); err != nil {
		t.Fatal(err)
	}
	m := readJSONFile(t, filepath.Join(dir, "orbita.config"))
	g, _ := m["gologin"].(map[string]any)
	if m["intl"] == nil || g["api_domain"] != "http://gologin.localhost:9" || g["profile_token"] == nil {
		t.Fatalf("orbita.config = %v", m)
	}
	if _, err := os.Stat(filepath.Join(dir, "Default", "orbita.config")); err == nil {
		t.Fatal("orbita.config must live at profile root, not Default/")
	}
}

func TestWritePreferences_ThreeFieldsOnly_PreservesExisting(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "Default"), 0755)
	os.WriteFile(prefsPath(dir), []byte(`{"keep":{"x":1},"gologin":{"canvasNoise":1,"profile_id":"old"}}`), 0644)
	if err := WritePreferences(dir, "p", "u", "trial"); err != nil {
		t.Fatal(err)
	}
	m := readJSONFile(t, prefsPath(dir))
	if m["keep"] == nil {
		t.Fatal("unrelated key dropped")
	}
	g := m["gologin"].(map[string]any)
	if len(g) != 3 || g["profile_id"] != "p" || g["userId"] != "u" || g["userPlanName"] != "trial" {
		t.Fatalf("gologin = %v", g)
	}
}

func TestWritePreferences_DropsLegacyProxyPref(t *testing.T) {
	dir := t.TempDir()
	if err := WriteLegacyPreferences(dir, nil, &ProxySpec{Host: "9.9.9.9", Port: 1, Username: "u", Password: "p"}); err != nil {
		t.Fatal(err)
	}
	if err := WritePreferences(dir, "p", "u", "trial"); err != nil {
		t.Fatal(err)
	}
	if p, ok := readJSONFile(t, prefsPath(dir))["proxy"]; ok {
		t.Fatalf("legacy proxy pref survived the switch to orbita: %v", p)
	}
}

func TestWritePreferences_CreatesFileWhenMissing(t *testing.T) {
	dir := t.TempDir()
	if err := WritePreferences(dir, "p", "u", "trial"); err != nil {
		t.Fatal(err)
	}
	if g := readJSONFile(t, prefsPath(dir))["gologin"].(map[string]any); g["profile_id"] != "p" {
		t.Fatalf("gologin = %v", g)
	}
}

// Legacy (orbita <=146) writer — the same cases were pinned against the app
// writers before the move.

func TestWriteLegacyPreferences_InjectsRawAsGologinBlock(t *testing.T) {
	dir := t.TempDir()
	raw := json.RawMessage(`{"profile_id":"p1","canvasNoise":0.5,"navigator":{"platform":"Win32"}}`)
	if err := WriteLegacyPreferences(dir, raw, nil); err != nil {
		t.Fatal(err)
	}
	g, ok := readJSONFile(t, prefsPath(dir))["gologin"].(map[string]any)
	if !ok || g["profile_id"] != "p1" || g["canvasNoise"] != 0.5 {
		t.Fatalf("gologin block = %v", g)
	}
}

func TestWriteLegacyPreferences_NullRawKeepsTemplateGologin(t *testing.T) {
	dir := t.TempDir()
	if err := WriteLegacyPreferences(dir, json.RawMessage("null"), nil); err != nil {
		t.Fatal(err)
	}
	if v, ok := readJSONFile(t, prefsPath(dir))["gologin"]; !ok || v != nil {
		t.Fatalf("gologin = %v, want template null", v)
	}
}

func TestWriteLegacyPreferences_NoProxyWritesNoneBlock(t *testing.T) {
	dir := t.TempDir()
	if err := WriteLegacyPreferences(dir, nil, nil); err != nil {
		t.Fatal(err)
	}
	p := readJSONFile(t, prefsPath(dir))["proxy"].(map[string]any)
	if p["mode"] != "none" || p["port"] != float64(80) || p["autoProxyRegion"] != "us" || p["host"] != "" {
		t.Fatalf("proxy = %v", p)
	}
}

func TestWriteLegacyPreferences_ProxyWithCredsEmbedsAuth(t *testing.T) {
	dir := t.TempDir()
	spec := &ProxySpec{Host: "1.2.3.4", Port: 8080, Username: "u", Password: "p"}
	if err := WriteLegacyPreferences(dir, nil, spec); err != nil {
		t.Fatal(err)
	}
	p := readJSONFile(t, prefsPath(dir))["proxy"].(map[string]any)
	if len(p) != 2 || p["mode"] != "fixed_servers" || p["server"] != "http://u:p@1.2.3.4:8080" {
		t.Fatalf("proxy = %v", p)
	}
}

func TestWriteLegacyPreferences_ProxyWithoutPasswordOmitsAuth(t *testing.T) {
	dir := t.TempDir()
	spec := &ProxySpec{Host: "1.2.3.4", Port: 8080, Username: "u"}
	if err := WriteLegacyPreferences(dir, nil, spec); err != nil {
		t.Fatal(err)
	}
	if s := readJSONFile(t, prefsPath(dir))["proxy"].(map[string]any)["server"]; s != "http://1.2.3.4:8080" {
		t.Fatalf("server = %v", s)
	}
}

func TestWriteLegacyPreferences_BacksUpExistingFile(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "Default"), 0755)
	os.WriteFile(prefsPath(dir), []byte(`{"old":true}`), 0644)
	if err := WriteLegacyPreferences(dir, nil, nil); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(prefsPath(dir) + ".bak"); err != nil || string(b) != `{"old":true}` {
		t.Fatalf("backup = %q, %v", b, err)
	}
	if _, ok := readJSONFile(t, prefsPath(dir))["old"]; ok {
		t.Fatal("old key leaked into new Preferences (writer must start from template)")
	}
}

func TestWriteLegacyPreferences_KeepsTemplateKeys(t *testing.T) {
	dir := t.TempDir()
	if err := WriteLegacyPreferences(dir, json.RawMessage(`{"a":1}`), nil); err != nil {
		t.Fatal(err)
	}
	got := readJSONFile(t, prefsPath(dir))
	for _, k := range []string{"gcm", "google", "intl", "invalidation", "media"} {
		if _, ok := got[k]; !ok {
			t.Fatalf("template key %q missing", k)
		}
	}
	intl := got["intl"].(map[string]any)
	if intl["selected_languages"] != "en-US,en" || intl["accept_languages"] != "en-US,en" || intl["app_locale"] != "en" {
		t.Fatalf("intl = %v", intl)
	}
}

func TestWriteLegacyPreferences_InvalidRawErrors(t *testing.T) {
	if err := WriteLegacyPreferences(t.TempDir(), json.RawMessage(`{bad`), nil); err == nil {
		t.Fatal("want error for invalid raw JSON")
	}
}

// A SOCKS5 proxy written as http:// would send HTTP CONNECT to a SOCKS port
// and the profile would have no network on orbita <147.
func TestWriteLegacyPreferences_Socks5KeepsScheme(t *testing.T) {
	dir := t.TempDir()
	spec := &ProxySpec{Mode: "socks5", Host: "1.2.3.4", Port: 1080, Username: "u", Password: "p"}
	if err := WriteLegacyPreferences(dir, nil, spec); err != nil {
		t.Fatal(err)
	}
	if s := readJSONFile(t, prefsPath(dir))["proxy"].(map[string]any)["server"]; s != "socks5://u:p@1.2.3.4:1080" {
		t.Fatalf("server = %v", s)
	}
}
