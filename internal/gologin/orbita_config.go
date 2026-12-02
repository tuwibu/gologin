package gologin

import (
	"encoding/json"
	"fmt"
	"strings"
)

// OrbitaConfig is the content of <profile>/orbita.config: the gologin object
// (API fingerprint + client ids + transport) and the intl block.
type OrbitaConfig struct {
	Intl    map[string]any `json:"intl"`
	Gologin map[string]any `json:"gologin"`
}

// transportKeys tell the browser where to fetch the encrypted config; they
// belong to orbita.config only, never to the encrypted payload itself.
var transportKeys = []string{"api_domain", "profile_token"}

// BuildOrbitaConfig turns the raw gologin object from ConfigureGologin into
// an orbita 147+ config. The API hardcodes dummy profile_id/userId, so both
// are always overwritten with the real ids — they key the service registry.
func BuildOrbitaConfig(raw json.RawMessage, profileID, userID, apiDomain string) (OrbitaConfig, error) {
	g := map[string]any{}
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &g); err != nil {
			return OrbitaConfig{}, fmt.Errorf("parse gologin config: %w", err)
		}
		if g == nil {
			g = map[string]any{}
		}
	}
	g["profile_id"] = profileID
	g["userId"] = userID
	g["api_domain"] = apiDomain
	g["profile_token"] = RunToken(userID, profileID)

	languages, _ := g["languages"].(string)
	return OrbitaConfig{Intl: buildIntl(languages), Gologin: g}, nil
}

// buildIntl mirrors the GoLogin app: the first language is both the UI
// locale and the forced language.
func buildIntl(languages string) map[string]any {
	languages = strings.TrimSpace(languages)
	first := "en-US"
	if languages != "" {
		if f := strings.TrimSpace(strings.Split(languages, ",")[0]); f != "" {
			first = f
		}
	} else {
		languages = first
	}
	return map[string]any{
		"accept_languages":   languages,
		"selected_languages": languages,
		"app_locale":         first,
		"forced_languages":   []string{first},
	}
}

// RegistryConfig is the plaintext the service encrypts for the browser:
// {gologin, intl} without the transport keys.
func RegistryConfig(cfg OrbitaConfig) ([]byte, error) {
	g := make(map[string]any, len(cfg.Gologin))
	for k, v := range cfg.Gologin {
		g[k] = v
	}
	for _, k := range transportKeys {
		delete(g, k)
	}
	b, err := json.Marshal(map[string]any{"gologin": g, "intl": cfg.Intl})
	if err != nil {
		return nil, fmt.Errorf("marshal registry config: %w", err)
	}
	return b, nil
}
