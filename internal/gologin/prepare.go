package gologin

import (
	"encoding/json"
	"fmt"
	"sync"
)

// orbitaMinMajor is the first orbita major that ignores the full config in
// Default/Preferences and fetches it encrypted from api_domain instead.
const orbitaMinMajor = 147

// ProxySpec is the proxy the app resolved for this launch; nil means direct.
type ProxySpec struct {
	Mode, Host, Username, Password string
	Port                           int
}

// PrepareInput is everything the kit needs; the app calls ConfigureGologin
// itself and passes the raw response — the kit never talks to the API.
type PrepareInput struct {
	ProfileDir string
	Version    string          // browser version, e.g. "147.0.8103.39"
	RawConfig  json.RawMessage // gologin object from ConfigureGologin
	ProfileID  string
	UserID     string // empty → ProfileID
	Proxy      *ProxySpec
}

// PrepareOutput is what the app applies to the launch and its teardown.
type PrepareOutput struct {
	ExtraFlags []string // chrome args for orbita
	APIDomain  string   // orbita >=147 only
	Cleanup    func()   // never nil; call once the browser has exited
}

// Prepare writes the profile config for the orbita model selected by the
// version major: >=147 registers the config with the local service and writes
// orbita.config + Preferences; older versions get the legacy full Preferences.
func Prepare(in PrepareInput) (PrepareOutput, error) {
	out := PrepareOutput{ExtraFlags: Flags(), Cleanup: func() {}}
	if MajorVersion(in.Version) < orbitaMinMajor {
		return out, WriteLegacyPreferences(in.ProfileDir, in.RawConfig, in.Proxy)
	}
	// Orbita >=147 routes the proxy via --proxy-server (not Preferences) and
	// honours webgl/dns overrides through the command line.
	out.ExtraFlags = append(out.ExtraFlags, conditionalFlags(in.RawConfig, in.Proxy)...)

	userID := in.UserID
	if userID == "" {
		userID = in.ProfileID
	}
	svc := DefaultService()
	if err := svc.Start(); err != nil {
		return out, err
	}
	cfg, err := BuildOrbitaConfig(in.RawConfig, in.ProfileID, userID, svc.BaseURL())
	if err != nil {
		return out, err
	}
	payload, err := RegistryConfig(cfg)
	if err != nil {
		return out, err
	}
	gen := svc.Register(in.ProfileID, userID, payload)
	var once sync.Once
	cleanup := func() { once.Do(func() { svc.unregisterGen(in.ProfileID, gen) }) }

	planName, _ := cfg.Gologin["userPlanName"].(string)
	if planName == "" {
		planName = "trial"
	}
	if err := WriteOrbitaConfig(in.ProfileDir, cfg); err != nil {
		cleanup()
		return out, err
	}
	if err := WritePreferences(in.ProfileDir, in.ProfileID, userID, planName); err != nil {
		cleanup()
		return out, fmt.Errorf("orbita preferences: %w", err)
	}
	out.APIDomain = svc.BaseURL()
	out.Cleanup = cleanup
	return out, nil
}

// Flags mirrors the official GoLogin orbita launcher args.
func Flags() []string {
	return []string{
		"--donut-pie=undefined",
		"--webrtc-ip-handling-policy=default_public_interface_only",
		"--component-updater=fast-update,initial-delay=0.1",
		"--disable-features=PrintCompositorLPAC",
		"--font-masking-mode=1",
		"--restore-last-session",
		"--lang=en-US",
		"--disable-encryption",
		"--flag-switches-begin",
		"--flag-switches-end",
	}
}

// conditionalFlags returns the args GoLogin adds only when the profile's
// config asks for them: proxy routing, custom DNS, and webgl-off. The static
// set lives in Flags(); Prepare appends these.
func conditionalFlags(raw json.RawMessage, proxy *ProxySpec) []string {
	var flags []string
	if proxy != nil && proxy.Host != "" {
		server := proxy.scheme() + "://" + proxy.address()
		if proxy.Username != "" && proxy.Password != "" {
			server = proxy.scheme() + "://" + proxy.userinfo() + "@" + proxy.address()
		}
		flags = append(flags, "--proxy-server="+server)
	}
	var g struct {
		DNS         string `json:"dns"`
		WebglParams struct {
			GlCanvas     string `json:"glCanvas"`
			Antialiasing *bool  `json:"antialiasing"`
		} `json:"webglParams"`
	}
	if len(raw) > 0 && string(raw) != "null" {
		_ = json.Unmarshal(raw, &g)
	}
	if g.DNS != "" {
		flags = append(flags, `--host-resolver-rules="`+g.DNS+`"`)
	}
	if g.WebglParams.GlCanvas == "webgl" {
		flags = append(flags, "--disable-webgl2")
	}
	if g.WebglParams.Antialiasing != nil && !*g.WebglParams.Antialiasing {
		flags = append(flags, "--webgl-antialiasing-mode=none")
	}
	return flags
}

// MajorVersion parses the leading int of a version ("147.0.0.1" → 147);
// unparseable input → 0. Kept local so the kit imports nothing from the apps.
func MajorVersion(version string) int {
	n, seen := 0, false
	for i := 0; i < len(version) && version[i] != '.'; i++ {
		c := version[i]
		if c < '0' || c > '9' {
			return 0
		}
		n, seen = n*10+int(c-'0'), true
	}
	if !seen {
		return 0
	}
	return n
}
