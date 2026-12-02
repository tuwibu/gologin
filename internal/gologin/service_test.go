package gologin

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
)

func startTestService(t *testing.T) *Service {
	t.Helper()
	s := NewService()
	if err := s.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Stop() })
	return s
}

// loopbackURL targets the listener directly; the browser reaches the same
// port through gologin.localhost.
func loopbackURL(s *Service, profileID, action string) string {
	return fmt.Sprintf("http://127.0.0.1:%d/browser/features/%s/%s", s.Port(), profileID, action)
}

func postJSON(t *testing.T, url string, body any) (int, map[string]any) {
	t.Helper()
	b, _ := json.Marshal(body)
	resp, err := http.Post(url, "application/json", bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	return resp.StatusCode, m
}

// orbitaHandshake plays the browser side of the protocol.
func orbitaHandshake(t *testing.T, s *Service, profileID string) ([]byte, int) {
	t.Helper()
	cPub, cPriv, _ := GenerateKeyPair()
	code, m := postJSON(t, loopbackURL(s, profileID, "profile-params-session-token"),
		map[string]string{"publicKey": hex.EncodeToString(cPub[:])})
	if code != http.StatusOK {
		return nil, code
	}
	p := decodeJWTPayload(t, m["token"].(string))
	sb, err := hex.DecodeString(p["pubKey"].(string))
	if err != nil || len(sb) != 32 {
		t.Fatalf("server pubKey = %v", p["pubKey"])
	}
	var sPub [32]byte
	copy(sPub[:], sb)
	key := SharedKey(sPub, cPriv)

	code, m = postJSON(t, loopbackURL(s, profileID, "profile-params-for-orbita"), map[string]string{})
	if code != http.StatusOK {
		return nil, code
	}
	plain, err := OpenHex(m["message"].(string), m["nonce"].(string), key)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	return plain, code
}

func TestService_HandshakeRoundTrip(t *testing.T) {
	s := startTestService(t)
	want := []byte(`{"gologin":{"profile_id":"p1"},"intl":{}}`)
	s.Register("p1", "u1", want)
	got, code := orbitaHandshake(t, s, "p1")
	if code != http.StatusOK || !bytes.Equal(got, want) {
		t.Fatalf("code=%d got=%s", code, got)
	}
}

func TestService_ConcurrentProfiles(t *testing.T) {
	s := startTestService(t)
	const n = 8
	for i := 0; i < n; i++ {
		s.Register(fmt.Sprintf("p%d", i), "u", []byte(fmt.Sprintf(`{"id":%d}`, i)))
	}
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			got, code := orbitaHandshake(t, s, fmt.Sprintf("p%d", i))
			if code != http.StatusOK || string(got) != fmt.Sprintf(`{"id":%d}`, i) {
				t.Errorf("profile %d: code=%d got=%s", i, code, got)
			}
		}(i)
	}
	wg.Wait()
}

func TestService_UnknownProfile404(t *testing.T) {
	s := startTestService(t)
	if _, code := orbitaHandshake(t, s, "nope"); code != http.StatusNotFound {
		t.Fatalf("code = %d, want 404", code)
	}
	// params without a prior key exchange must not crash either.
	s.Register("p1", "u", []byte("{}"))
	if code, _ := postJSON(t, loopbackURL(s, "p1", "profile-params-for-orbita"), nil); code != http.StatusNotFound {
		t.Fatalf("params before session: code = %d", code)
	}
}

func TestService_PasskeyEndpoint404(t *testing.T) {
	s := startTestService(t)
	s.Register("p1", "u", []byte("{}"))
	if code, _ := postJSON(t, loopbackURL(s, "p1", "passkeys"), nil); code != http.StatusNotFound {
		t.Fatalf("code = %d", code)
	}
	resp, err := http.Get(fmt.Sprintf("http://127.0.0.1:%d/whatever", s.Port()))
	if err != nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("root path: %v %v", resp, err)
	}
}

func TestService_RunTokenEndpoint(t *testing.T) {
	s := startTestService(t)
	s.Register("p1", "u1", []byte("{}"))
	code, m := postJSON(t, loopbackURL(s, "p1", "profile-params-for-orbita-token"), nil)
	if code != http.StatusOK {
		t.Fatalf("code = %d", code)
	}
	if p := decodeJWTPayload(t, m["token"].(string)); p["profileId"] != "p1" || p["sub"] != "u1" {
		t.Fatalf("payload = %v", p)
	}
}

func TestService_BaseURLUsesLocalhostDomain(t *testing.T) {
	s := startTestService(t)
	if !regexp.MustCompile(`^http://gologin\.localhost:\d+$`).MatchString(s.BaseURL()) {
		t.Fatalf("BaseURL = %s", s.BaseURL())
	}
	if !strings.HasSuffix(s.BaseURL(), fmt.Sprintf(":%d", s.Port())) {
		t.Fatal("BaseURL port mismatch")
	}
}

func TestService_StartIsIdempotent(t *testing.T) {
	s := startTestService(t)
	port := s.Port()
	if err := s.Start(); err != nil || s.Port() != port {
		t.Fatalf("second Start rebound: %v port %d→%d", err, port, s.Port())
	}
}

func TestService_Unregister_RemovesState(t *testing.T) {
	s := startTestService(t)
	s.Register("p1", "u", []byte("{}"))
	s.Unregister("p1")
	if _, code := orbitaHandshake(t, s, "p1"); code != http.StatusNotFound {
		t.Fatalf("code = %d, want 404 after Unregister", code)
	}
}

func TestService_StaleUnregisterKeepsNewerRegistration(t *testing.T) {
	s := startTestService(t)
	old := s.Register("p1", "u", []byte(`{"v":1}`))
	s.Register("p1", "u", []byte(`{"v":2}`))
	s.unregisterGen("p1", old)
	if got, code := orbitaHandshake(t, s, "p1"); code != http.StatusOK || string(got) != `{"v":2}` {
		t.Fatalf("relaunch lost its config: code=%d got=%s", code, got)
	}
}
