package gologin

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"

	"golang.org/x/crypto/nacl/box"
)

// nacl/box is XSalsa20-Poly1305 over an X25519 shared key — the same
// primitive as libsodium crypto_box_easy_afternm, which orbita's chrome.dll
// uses to open the config. Wire encoding is hex (orbita rejects base64).

// GenerateKeyPair returns a fresh X25519 keypair (crypto_box_keypair).
func GenerateKeyPair() (pub, priv [32]byte, err error) {
	p, s, err := box.GenerateKey(rand.Reader)
	if err != nil {
		return pub, priv, fmt.Errorf("generate keypair: %w", err)
	}
	return *p, *s, nil
}

// SharedKey precomputes the box key from the peer public key and own private
// key (crypto_box_beforenm). Both sides derive the same value.
func SharedKey(peerPub, priv [32]byte) [32]byte {
	var k [32]byte
	box.Precompute(&k, &peerPub, &priv)
	return k
}

// SealHex encrypts plaintext with a random 24-byte nonce; both outputs are hex.
func SealHex(plaintext []byte, shared [32]byte) (msgHex, nonceHex string, err error) {
	var nonce [24]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", "", fmt.Errorf("nonce: %w", err)
	}
	ct := box.SealAfterPrecomputation(nil, plaintext, &nonce, &shared)
	return hex.EncodeToString(ct), hex.EncodeToString(nonce[:]), nil
}

// OpenHex reverses SealHex; it fails on a wrong key or tampered ciphertext.
func OpenHex(msgHex, nonceHex string, shared [32]byte) ([]byte, error) {
	ct, err := hex.DecodeString(msgHex)
	if err != nil {
		return nil, fmt.Errorf("message hex: %w", err)
	}
	nb, err := hex.DecodeString(nonceHex)
	if err != nil || len(nb) != 24 {
		return nil, errors.New("nonce must be 24 bytes hex")
	}
	var nonce [24]byte
	copy(nonce[:], nb)
	out, ok := box.OpenAfterPrecomputation(nil, ct, &nonce, &shared)
	if !ok {
		return nil, errors.New("box open failed")
	}
	return out, nil
}
