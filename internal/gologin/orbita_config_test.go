package gologin

import (
	"encoding/json"
	"strings"
	"testing"
)

const apiDummyRaw = `{"profile_id":"69807dc9e3379d345209d271","userId":"69807d31e3379d345208f031",
"userPlanName":"trial","languages":"vi-VN,vi,en-US","canvasNoise":0.82,"webgl_noise_value":7.25,
"webGpu":{"api":{"gpu":true}},"webgl":{"metadata":{"vendor":"v"}}}`

func TestBuildOrbitaConfig_OverridesIds(t *testing.T) {
	cfg, err := BuildOrbitaConfig(json.RawMessage(apiDummyRaw), "real-p", "real-u", "http://gologin.localhost:1")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Gologin["profile_id"] != "real-p" || cfg.Gologin["userId"] != "real-u" {
		t.Fatalf("ids not overridden: %v / %v", cfg.Gologin["profile_id"], cfg.Gologin["userId"])
	}
}

func TestBuildOrbitaConfig_InjectsTransport(t *testing.T) {
	cfg, _ := BuildOrbitaConfig(json.RawMessage(apiDummyRaw), "p", "u", "http://gologin.localhost:5555")
	if cfg.Gologin["api_domain"] != "http://gologin.localhost:5555" {
		t.Fatalf("api_domain = %v", cfg.Gologin["api_domain"])
	}
	tok, _ := cfg.Gologin["profile_token"].(string)
	if p := decodeJWTPayload(t, tok); p["profileId"] != "p" || p["sub"] != "u" {
		t.Fatalf("profile_token payload = %v", p)
	}
}

func TestBuildOrbitaConfig_BuildsIntl(t *testing.T) {
	cfg, _ := BuildOrbitaConfig(json.RawMessage(apiDummyRaw), "p", "u", "x")
	if cfg.Intl["app_locale"] != "vi-VN" || cfg.Intl["accept_languages"] != "vi-VN,vi,en-US" {
		t.Fatalf("intl = %v", cfg.Intl)
	}
	if f, _ := cfg.Intl["forced_languages"].([]string); len(f) != 1 || f[0] != "vi-VN" {
		t.Fatalf("forced_languages = %v", cfg.Intl["forced_languages"])
	}
}

func TestBuildOrbitaConfig_IntlDefaultsWhenNoLanguages(t *testing.T) {
	cfg, _ := BuildOrbitaConfig(json.RawMessage(`{}`), "p", "u", "x")
	if cfg.Intl["app_locale"] != "en-US" {
		t.Fatalf("intl = %v", cfg.Intl)
	}
}

func TestBuildOrbitaConfig_InvalidRawErrors(t *testing.T) {
	if _, err := BuildOrbitaConfig(json.RawMessage(`{bad`), "p", "u", "x"); err == nil {
		t.Fatal("want error")
	}
}

func TestRegistryConfig_StripsTransport(t *testing.T) {
	cfg, _ := BuildOrbitaConfig(json.RawMessage(apiDummyRaw), "p", "u", "http://gologin.localhost:1")
	b, err := RegistryConfig(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if s := string(b); strings.Contains(s, "api_domain") || strings.Contains(s, "profile_token") {
		t.Fatalf("transport leaked into plaintext: %s", s)
	}
	var m struct {
		Gologin map[string]any `json:"gologin"`
		Intl    map[string]any `json:"intl"`
	}
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	if m.Gologin["canvasNoise"] != 0.82 || m.Gologin["webGpu"] == nil || m.Gologin["webgl"] == nil || m.Intl == nil {
		t.Fatalf("fingerprint fields lost: %v", m)
	}
	// Building the payload must not mutate the config written to orbita.config.
	if cfg.Gologin["api_domain"] == nil {
		t.Fatal("RegistryConfig mutated cfg")
	}
}
