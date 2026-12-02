package gologin

import (
	"bytes"
	"encoding/hex"
	"testing"
)

func TestBox_RoundTrip(t *testing.T) {
	cPub, cPriv, err := GenerateKeyPair()
	if err != nil {
		t.Fatal(err)
	}
	sPub, sPriv, err := GenerateKeyPair()
	if err != nil {
		t.Fatal(err)
	}
	serverKey := SharedKey(cPub, sPriv)
	clientKey := SharedKey(sPub, cPriv)
	if serverKey != clientKey {
		t.Fatal("shared key not symmetric")
	}
	plain := []byte(`{"gologin":{"profile_id":"p1"}}`)
	msg, nonce, err := SealHex(plain, serverKey)
	if err != nil {
		t.Fatal(err)
	}
	got, err := OpenHex(msg, nonce, clientKey)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, plain) {
		t.Fatalf("got %q", got)
	}
}

func TestBox_HexEncoding(t *testing.T) {
	_, priv, _ := GenerateKeyPair()
	pub, _, _ := GenerateKeyPair()
	msg, nonce, err := SealHex([]byte("x"), SharedKey(pub, priv))
	if err != nil {
		t.Fatal(err)
	}
	if len(nonce) != 48 {
		t.Fatalf("nonce hex len = %d, want 48", len(nonce))
	}
	if _, err := hex.DecodeString(nonce); err != nil {
		t.Fatalf("nonce not hex: %v", err)
	}
	if _, err := hex.DecodeString(msg); err != nil {
		t.Fatalf("message not hex: %v", err)
	}
}

func TestBox_OpenRejectsTamperedCipher(t *testing.T) {
	_, priv, _ := GenerateKeyPair()
	pub, _, _ := GenerateKeyPair()
	key := SharedKey(pub, priv)
	msg, nonce, _ := SealHex([]byte("secret"), key)
	b, _ := hex.DecodeString(msg)
	b[0] ^= 0xff
	if _, err := OpenHex(hex.EncodeToString(b), nonce, key); err == nil {
		t.Fatal("want error on tampered ciphertext")
	}
}
