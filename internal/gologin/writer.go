package gologin

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
)

//go:embed gologin_preferences.json
var legacyPreferencesTemplate []byte

// WriteOrbitaConfig writes <profileDir>/orbita.config (profile root, not
// Default/) — orbita reads api_domain + profile_token from it and deletes it.
func WriteOrbitaConfig(profileDir string, cfg OrbitaConfig) error {
	if err := os.MkdirAll(profileDir, 0755); err != nil {
		return fmt.Errorf("create profile dir %s: %w", profileDir, err)
	}
	b, err := json.Marshal(cfg)
	if err != nil {
		return fmt.Errorf("marshal orbita.config: %w", err)
	}
	path := filepath.Join(profileDir, "orbita.config")
	if err := os.WriteFile(path, b, 0644); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	return nil
}

// WritePreferences sets Default/Preferences.gologin to the three identity
// fields orbita 147+ expects there, keeping every other key in the file. The
// full fingerprint travels over the encrypted channel, not through this file.
func WritePreferences(profileDir, profileID, userID, userPlanName string) error {
	defaultDir := filepath.Join(profileDir, "Default")
	if err := os.MkdirAll(defaultDir, 0755); err != nil {
		return fmt.Errorf("create Default dir %s: %w", defaultDir, err)
	}
	path := filepath.Join(defaultDir, "Preferences")
	prefs := map[string]any{}
	if b, err := os.ReadFile(path); err == nil {
		// A corrupt file is replaced rather than blocking the launch.
		if json.Unmarshal(b, &prefs) != nil || prefs == nil {
			prefs = map[string]any{}
		}
	}
	prefs["gologin"] = map[string]any{"profile_id": profileID, "userId": userID, "userPlanName": userPlanName}
	// A profile last opened on the legacy model carries a root proxy pref
	// (with credentials). The proxy now comes from --proxy-server only; a
	// stale pref would route a proxy-less launch through the old proxy.
	delete(prefs, "proxy")
	b, err := json.Marshal(prefs)
	if err != nil {
		return fmt.Errorf("marshal Preferences: %w", err)
	}
	if err := os.WriteFile(path, b, 0644); err != nil {
		return fmt.Errorf("write GoLogin Preferences %s: %w", path, err)
	}
	return nil
}

// WriteLegacyPreferences is the orbita <=146 writer: merges the gologin API
// response (raw) into the embedded base Preferences template, injects the
// proxy block, then writes <profileDir>/Default/Preferences. An existing file
// is backed up first. proxy may be nil when there is no proxy configured.
func WriteLegacyPreferences(profileDir string, raw json.RawMessage, proxy *ProxySpec) error {
	defaultDir := filepath.Join(profileDir, "Default")
	if err := os.MkdirAll(defaultDir, 0755); err != nil {
		return fmt.Errorf("create Default dir %s: %w", defaultDir, err)
	}

	var base map[string]interface{}
	if err := json.Unmarshal(legacyPreferencesTemplate, &base); err != nil {
		return fmt.Errorf("parse gologin_preferences.json: %w", err)
	}

	if len(raw) > 0 && string(raw) != "null" {
		var gologinObj interface{}
		if err := json.Unmarshal(raw, &gologinObj); err != nil {
			return fmt.Errorf("parse gologin API response: %w", err)
		}
		base["gologin"] = gologinObj
	}

	// Root-level proxy block — Chrome reads this for network routing.
	base["proxy"] = legacyProxyBlock(proxy)

	finalData, err := json.Marshal(base)
	if err != nil {
		return fmt.Errorf("marshal Preferences: %w", err)
	}

	prefsPath := filepath.Join(defaultDir, "Preferences")
	if _, err := os.Stat(prefsPath); err == nil {
		// Best-effort backup; failure must not block launch.
		_ = os.Rename(prefsPath, prefsPath+".bak")
	}

	if err := os.WriteFile(prefsPath, finalData, 0644); err != nil {
		return fmt.Errorf("write GoLogin Preferences %s: %w", prefsPath, err)
	}
	return nil
}

func legacyProxyBlock(p *ProxySpec) map[string]interface{} {
	addr := p.address()
	if addr == "" {
		return map[string]interface{}{
			"autoProxyRegion": "us",
			"host":            "",
			"mode":            "none",
			"password":        "",
			"port":            80,
			"torProxyRegion":  "us",
			"username":        "",
		}
	}
	proxyServer := fmt.Sprintf("%s://%s", p.scheme(), addr)
	if p.Username != "" && p.Password != "" {
		proxyServer = p.scheme() + "://" + p.userinfo() + "@" + addr
	}
	return map[string]interface{}{
		"mode":   "fixed_servers",
		"server": proxyServer,
	}
}

// address returns host:port (or host alone when Port is 0, matching an app
// address that carried no port).
func (p *ProxySpec) address() string {
	if p == nil || p.Host == "" {
		return ""
	}
	if p.Port == 0 {
		return p.Host
	}
	return net.JoinHostPort(p.Host, strconv.Itoa(p.Port))
}

// scheme is the proxy URL scheme for Mode: "socks5" stays socks5, anything
// else (including "") is http.
func (p *ProxySpec) scheme() string {
	if p.Mode == "socks5" {
		return "socks5"
	}
	return "http"
}

// userinfo is user:pass percent-escaped for a URL, so credentials containing
// @ : / # cannot be misread as the host or cut the URL short.
func (p *ProxySpec) userinfo() string {
	return url.UserPassword(p.Username, p.Password).String()
}
