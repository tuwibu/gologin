package gologin

import (
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strconv"
	"testing"
)

type goldenCase struct {
	Name  string `json:"name"`
	Input struct {
		Version string          `json:"version"`
		FPRaw   json.RawMessage `json:"fp_raw"`
		Value   json.RawMessage `json:"value"`
		Proxy   *struct {
			Schema   string `json:"schema"`
			IP       string `json:"ip"`
			Port     string `json:"port"`
			Username string `json:"username"`
			Password string `json:"password"`
		} `json:"proxy"`
		Timezone     string  `json:"timezone"`
		Lat          float64 `json:"lat"`
		Lon          float64 `json:"lon"`
		EnableWebRTC bool    `json:"enable_webrtc"`
		Name         string  `json:"name"`
	} `json:"input"`
	Output map[string]any `json:"output"`
}

func loadGolden(t *testing.T) []goldenCase {
	t.Helper()
	b, err := os.ReadFile("testdata/configure-gologin-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Cases []goldenCase `json:"cases"`
	}
	if err := json.Unmarshal(b, &g); err != nil {
		t.Fatal(err)
	}
	if len(g.Cases) == 0 {
		t.Fatal("no golden cases")
	}
	return g.Cases
}

// TestBuildConfigMatchesGolden: Go output equals the original TS
// configureGologin output field-by-field (profile_id/userId excluded: TS
// hardcodes them, Go takes them from input).
func TestBuildConfigMatchesGolden(t *testing.T) {
	for _, c := range loadGolden(t) {
		t.Run(c.Name, func(t *testing.T) {
			in := BuildInput{
				Name: c.Name, Version: c.Input.Version, ProfileID: "pid", UserID: "uid",
				FPRaw: c.Input.FPRaw, FPValue: c.Input.Value,
				Timezone: c.Input.Timezone, Lat: c.Input.Lat, Lon: c.Input.Lon,
				EnableWebRTC: c.Input.EnableWebRTC,
			}
			if p := c.Input.Proxy; p != nil {
				port, _ := strconv.Atoi(p.Port)
				in.Proxy = &ProxySpec{Mode: p.Schema, Host: p.IP, Port: port, Username: p.Username, Password: p.Password}
			}
			raw, err := BuildConfig(in)
			if err != nil {
				t.Fatal(err)
			}
			var got map[string]any
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatal(err)
			}
			if got["profile_id"] != "pid" || got["userId"] != "uid" {
				t.Fatalf("profile_id/userId = %v/%v", got["profile_id"], got["userId"])
			}
			want := c.Output
			for _, k := range []string{"profile_id", "userId"} {
				delete(got, k)
				delete(want, k)
			}
			for k, wv := range want {
				if !reflect.DeepEqual(got[k], wv) {
					t.Errorf("field %q:\n got  %v\n want %v", k, got[k], wv)
				}
			}
			for k := range got {
				if _, ok := want[k]; !ok {
					t.Errorf("unexpected field %q", k)
				}
			}
		})
	}
}

func TestBuildConfigRejectsIncompleteFingerprint(t *testing.T) {
	val := json.RawMessage(`{"canvas":1}`)
	for name, raw := range map[string]string{
		"no navigator":   `{"os":"win"}`,
		"bad resolution": `{"navigator":{"resolution":"wide"}}`,
	} {
		_, err := BuildConfig(BuildInput{FPRaw: json.RawMessage(raw), FPValue: val})
		if !errors.Is(err, ErrBadFingerprint) {
			t.Errorf("%s: err = %v, want ErrBadFingerprint", name, err)
		}
	}
}

func TestBuildConfigRejectsUnknownProxySchema(t *testing.T) {
	_, err := BuildConfig(BuildInput{
		FPRaw: json.RawMessage(`{"navigator":{}}`), FPValue: json.RawMessage(`{}`),
		Proxy: &ProxySpec{Mode: "ftp", Host: "h", Port: 1},
	})
	if err == nil {
		t.Fatal("expected error for schema ftp")
	}
}
