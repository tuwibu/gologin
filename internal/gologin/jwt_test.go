package gologin

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func decodeJWTPayload(t *testing.T, tok string) map[string]any {
	t.Helper()
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		t.Fatalf("token has %d parts, want 3", len(parts))
	}
	b, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		t.Fatalf("payload not base64url: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("payload not JSON: %v", err)
	}
	return m
}

func TestRunToken_Structure(t *testing.T) {
	p := decodeJWTPayload(t, RunToken("u1", "p1"))
	if p["type"] != "get-profile-params-for-orbita" || p["sub"] != "u1" || p["profileId"] != "p1" {
		t.Fatalf("payload = %v", p)
	}
	if p["exp"].(float64) <= p["iat"].(float64) {
		t.Fatalf("exp %v must be after iat %v", p["exp"], p["iat"])
	}
}

func TestSessionToken_CarriesServerPubKey(t *testing.T) {
	p := decodeJWTPayload(t, SessionToken("u1", "p1", "abcd"))
	if p["pubKey"] != "abcd" || p["profileId"] != "p1" {
		t.Fatalf("payload = %v", p)
	}
}
