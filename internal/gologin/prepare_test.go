package gologin

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

func TestMajorVersion(t *testing.T) {
	cases := map[string]int{"147.0.8103.39": 147, "120": 120, "": 0, "x.1": 0, "146.0": 146}
	for in, want := range cases {
		if got := MajorVersion(in); got != want {
			t.Errorf("MajorVersion(%q) = %d, want %d", in, got, want)
		}
	}
}

func TestPrepare_Orbita147_WritesConfigAndRegisters(t *testing.T) {
	dir := t.TempDir()
	out, err := Prepare(PrepareInput{
		ProfileDir: dir, Version: "147.0.8103.39", RawConfig: json.RawMessage(apiDummyRaw),
		ProfileID: "p147", UserID: "u147",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^http://gologin\.localhost:\d+$`).MatchString(out.APIDomain) {
		t.Fatalf("APIDomain = %q", out.APIDomain)
	}
	if !reflect.DeepEqual(out.ExtraFlags, Flags()) {
		t.Fatalf("ExtraFlags = %v", out.ExtraFlags)
	}
	oc := readJSONFile(t, filepath.Join(dir, "orbita.config"))
	if oc["gologin"].(map[string]any)["api_domain"] != out.APIDomain {
		t.Fatal("orbita.config api_domain != APIDomain")
	}
	g := readJSONFile(t, prefsPath(dir))["gologin"].(map[string]any)
	if len(g) != 3 || g["profile_id"] != "p147" {
		t.Fatalf("Preferences.gologin = %v", g)
	}

	svc := DefaultService()
	plain, code := orbitaHandshake(t, svc, "p147")
	if code != http.StatusOK {
		t.Fatalf("handshake code = %d", code)
	}
	var reg map[string]map[string]any
	json.Unmarshal(plain, &reg)
	if reg["gologin"]["profile_id"] != "p147" || reg["gologin"]["api_domain"] != nil {
		t.Fatalf("registered payload = %s", plain)
	}

	out.Cleanup()
	if _, code := orbitaHandshake(t, svc, "p147"); code != http.StatusNotFound {
		t.Fatalf("after Cleanup code = %d, want 404", code)
	}
}

func TestPrepare_UserIDFallsBackToProfileID(t *testing.T) {
	dir := t.TempDir()
	out, err := Prepare(PrepareInput{ProfileDir: dir, Version: "147.0.0.1", RawConfig: json.RawMessage(`{}`), ProfileID: "p"})
	if err != nil {
		t.Fatal(err)
	}
	defer out.Cleanup()
	if g := readJSONFile(t, prefsPath(dir))["gologin"].(map[string]any); g["userId"] != "p" {
		t.Fatalf("userId = %v", g["userId"])
	}
}

func TestPrepare_Legacy146_WritesFullPreferences(t *testing.T) {
	dir := t.TempDir()
	out, err := Prepare(PrepareInput{
		ProfileDir: dir, Version: "120.0.6099.71", RawConfig: json.RawMessage(`{"profile_id":"api","canvasNoise":0.5}`),
		ProfileID: "p", UserID: "u", Proxy: &ProxySpec{Host: "1.2.3.4", Port: 80, Username: "a", Password: "b"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if out.APIDomain != "" || out.Cleanup == nil {
		t.Fatalf("legacy out = %+v", out)
	}
	out.Cleanup() // noop, must not panic
	if !reflect.DeepEqual(out.ExtraFlags, Flags()) {
		t.Fatalf("ExtraFlags = %v", out.ExtraFlags)
	}
	if _, err := os.Stat(filepath.Join(dir, "orbita.config")); err == nil {
		t.Fatal("legacy path must not write orbita.config")
	}
	m := readJSONFile(t, prefsPath(dir))
	// Legacy keeps the API object verbatim, ids included (unchanged behaviour).
	if g := m["gologin"].(map[string]any); g["profile_id"] != "api" || g["canvasNoise"] != 0.5 {
		t.Fatalf("gologin = %v", g)
	}
	if p := m["proxy"].(map[string]any); p["server"] != "http://a:b@1.2.3.4:80" {
		t.Fatalf("proxy = %v", p)
	}
}

func TestPrepare_GateBoundary(t *testing.T) {
	for _, tc := range []struct {
		version string
		orbita  bool
	}{{"146.9.9.9", false}, {"147.0.0.0", true}, {"", false}} {
		dir := t.TempDir()
		out, err := Prepare(PrepareInput{ProfileDir: dir, Version: tc.version, RawConfig: json.RawMessage(`{}`), ProfileID: "gate"})
		if err != nil {
			t.Fatal(err)
		}
		_, statErr := os.Stat(filepath.Join(dir, "orbita.config"))
		if (statErr == nil) != tc.orbita || (out.APIDomain != "") != tc.orbita {
			t.Errorf("version %q: orbita.config=%v APIDomain=%q", tc.version, statErr == nil, out.APIDomain)
		}
		out.Cleanup()
	}
}

// Orbita >=147 routes traffic by --proxy-server alone, so its scheme must
// follow the proxy type: socks5 stays socks5, an unset mode means http.
func TestPrepare_Orbita147_ProxyServerFlagFollowsScheme(t *testing.T) {
	for _, tc := range []struct {
		mode, want string
	}{
		{"socks5", "--proxy-server=socks5://u:p@1.2.3.4:1080"},
		{"http", "--proxy-server=http://u:p@1.2.3.4:1080"},
		{"", "--proxy-server=http://u:p@1.2.3.4:1080"},
	} {
		out, err := Prepare(PrepareInput{
			ProfileDir: t.TempDir(), Version: "147.0.0.1", RawConfig: json.RawMessage(`{}`), ProfileID: "px",
			Proxy: &ProxySpec{Mode: tc.mode, Host: "1.2.3.4", Port: 1080, Username: "u", Password: "p"},
		})
		if err != nil {
			t.Fatal(err)
		}
		out.Cleanup()
		found := false
		for _, f := range out.ExtraFlags {
			if f == tc.want {
				found = true
			}
		}
		if !found {
			t.Errorf("mode %q: flags %v lack %s", tc.mode, out.ExtraFlags, tc.want)
		}
	}
}

// A password with URL metacharacters must survive the trip into the proxy
// URL intact and must not move the host: "p@ss" unescaped would route to "ss@host".
func TestProxyURL_EscapesCredentials(t *testing.T) {
	spec := &ProxySpec{Mode: "socks5", Host: "1.2.3.4", Port: 1080, Username: "us:er", Password: "p@ss:/#x"}
	check := func(where, server string) {
		t.Helper()
		u, err := url.Parse(server)
		if err != nil {
			t.Fatalf("%s: %q does not parse: %v", where, server, err)
		}
		pw, _ := u.User.Password()
		if u.Scheme != "socks5" || u.Host != "1.2.3.4:1080" || u.User.Username() != "us:er" || pw != "p@ss:/#x" {
			t.Fatalf("%s: %q parsed to scheme=%s host=%s user=%s pass=%s", where, server, u.Scheme, u.Host, u.User.Username(), pw)
		}
	}

	out, err := Prepare(PrepareInput{ProfileDir: t.TempDir(), Version: "147.0.0.1", RawConfig: json.RawMessage(`{}`), ProfileID: "esc", Proxy: spec})
	if err != nil {
		t.Fatal(err)
	}
	out.Cleanup()
	found := false
	for _, f := range out.ExtraFlags {
		if s, ok := strings.CutPrefix(f, "--proxy-server="); ok {
			found = true
			check("flag", s)
		}
	}
	if !found {
		t.Fatal("no --proxy-server flag")
	}

	dir := t.TempDir()
	if err := WriteLegacyPreferences(dir, nil, spec); err != nil {
		t.Fatal(err)
	}
	check("legacy", readJSONFile(t, prefsPath(dir))["proxy"].(map[string]any)["server"].(string))
}
