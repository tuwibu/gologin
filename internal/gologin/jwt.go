package gologin

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"time"
)

// orbita does not verify the HS256 signature (jwt_validator.cc logs
// "not implemented, always true"), so a self-issued secret is enough; only the
// payload shape matters.
var jwtSecret = []byte("gologin-local")

const tokenType = "get-profile-params-for-orbita"

func b64url(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func signJWT(payload map[string]any) string {
	h, _ := json.Marshal(map[string]string{"alg": "HS256", "typ": "JWT"})
	p, _ := json.Marshal(payload)
	unsigned := b64url(h) + "." + b64url(p)
	mac := hmac.New(sha256.New, jwtSecret)
	mac.Write([]byte(unsigned))
	return unsigned + "." + b64url(mac.Sum(nil))
}

// RunToken is the profile_token written into orbita.config.
func RunToken(userID, profileID string) string {
	now := time.Now().Unix()
	return signJWT(map[string]any{
		"type": tokenType, "sub": userID, "profileId": profileID, "uid": "",
		"iat": now, "exp": now + 3600,
	})
}

// SessionToken answers the key exchange; pubKey carries the server X25519
// public key (hex) the browser derives the shared key from.
func SessionToken(userID, profileID, serverPubHex string) string {
	return signJWT(map[string]any{
		"type": tokenType, "sub": userID, "profileId": profileID,
		"pubKey": serverPubHex, "iat": time.Now().Unix(),
	})
}
