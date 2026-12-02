package gologin

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// serviceHost is what orbita sees in api_domain. Chromium resolves any
// *.localhost to loopback without DNS, so the launch works offline and needs
// no hosts-file entry or admin rights.
const serviceHost = "gologin.localhost"

// Service is the local stand-in for GoLogin's config API: it answers orbita's
// X25519 handshake and serves each registered profile's config encrypted.
// One instance per process serves every profile; state is keyed by profileID.
type Service struct {
	mu      sync.Mutex
	ln      net.Listener
	srv     *http.Server
	port    int
	gen     uint64
	entries map[string]*serviceEntry
}

type serviceEntry struct {
	gen       uint64
	userID    string
	plaintext []byte
	shared    *[32]byte // set by the session-token exchange
}

// NewService returns a stopped service; most callers want DefaultService.
func NewService() *Service {
	return &Service{entries: map[string]*serviceEntry{}}
}

var (
	defaultSvcOnce sync.Once
	defaultSvc     *Service
)

// DefaultService is the per-process singleton used by Prepare.
func DefaultService() *Service {
	defaultSvcOnce.Do(func() { defaultSvc = NewService() })
	return defaultSvc
}

// Start binds a free loopback port once; later calls are no-ops.
func (s *Service) Start() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ln != nil {
		return nil
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("gologin service listen: %w", err)
	}
	s.ln = ln
	s.port = ln.Addr().(*net.TCPAddr).Port
	s.srv = &http.Server{Handler: http.HandlerFunc(s.handle), ReadHeaderTimeout: 10 * time.Second}
	go func(srv *http.Server, ln net.Listener) {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("[gologinkit] service stopped: %v", err)
		}
	}(s.srv, ln)
	return nil
}

// Stop closes the listener. Registered entries are kept.
func (s *Service) Stop() error {
	s.mu.Lock()
	srv := s.srv
	s.srv, s.ln, s.port = nil, nil, 0
	s.mu.Unlock()
	if srv == nil {
		return nil
	}
	return srv.Close()
}

// Port is the bound port (0 when stopped).
func (s *Service) Port() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.port
}

// BaseURL is the api_domain value written into orbita.config.
func (s *Service) BaseURL() string {
	return fmt.Sprintf("http://%s:%d", serviceHost, s.Port())
}

// Register stores the plaintext config served to profileID, replacing any
// previous registration and its session. The returned generation lets a late
// cleanup from an earlier launch leave a newer registration alone.
func (s *Service) Register(profileID, userID string, plaintext []byte) uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.gen++
	s.entries[profileID] = &serviceEntry{gen: s.gen, userID: userID, plaintext: plaintext}
	return s.gen
}

// Unregister drops profileID unconditionally.
func (s *Service) Unregister(profileID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.entries, profileID)
}

func (s *Service) unregisterGen(profileID string, gen uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e, ok := s.entries[profileID]; ok && e.gen == gen {
		delete(s.entries, profileID)
	}
}

const featuresPrefix = "/browser/features/"

func (s *Service) handle(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if rec := recover(); rec != nil {
			log.Printf("[gologinkit] handler panic: %v", rec)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
		}
	}()
	rest, ok := strings.CutPrefix(r.URL.Path, featuresPrefix)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not served"})
		return
	}
	profileID, action, _ := strings.Cut(rest, "/")
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))

	switch action {
	case "profile-params-session-token":
		s.keyExchange(w, r, profileID, body)
	case "profile-params-for-orbita":
		s.params(w, profileID)
	case "profile-params-for-orbita-token":
		s.runToken(w, profileID)
	default:
		// Passkeys and other GoLogin endpoints are not needed to launch.
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not served"})
	}
}

func (s *Service) keyExchange(w http.ResponseWriter, r *http.Request, profileID string, body []byte) {
	clientPub, ok := parseClientPub(body, r)
	if !ok {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing client public key"})
		return
	}
	serverPub, serverPriv, err := GenerateKeyPair()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "keygen"})
		return
	}
	shared := SharedKey(clientPub, serverPriv)

	s.mu.Lock()
	e, found := s.entries[profileID]
	if found {
		e.shared = &shared
	}
	s.mu.Unlock()
	if !found {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "unknown profile"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"token": SessionToken(e.userID, profileID, hex.EncodeToString(serverPub[:])),
	})
}

func (s *Service) params(w http.ResponseWriter, profileID string) {
	s.mu.Lock()
	e, found := s.entries[profileID]
	var shared *[32]byte
	var plaintext []byte
	if found {
		shared, plaintext = e.shared, e.plaintext
	}
	s.mu.Unlock()
	if shared == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no session for profile"})
		return
	}
	msg, nonce, err := SealHex(plaintext, *shared)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "seal"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": msg, "nonce": nonce})
}

func (s *Service) runToken(w http.ResponseWriter, profileID string) {
	s.mu.Lock()
	e, found := s.entries[profileID]
	s.mu.Unlock()
	if !found {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "unknown profile"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": RunToken(e.userID, profileID)})
}

// parseClientPub accepts the key under any of the names the browser has been
// seen to use, hex or base64, in the JSON body or the query string.
func parseClientPub(body []byte, r *http.Request) ([32]byte, bool) {
	names := []string{"publicKey", "pubKey", "public_key", "clientKey", "key"}
	var j map[string]any
	if len(body) > 0 && json.Unmarshal(body, &j) == nil {
		for _, k := range names {
			if v, ok := j[k].(string); ok {
				if key, ok := decodeKey(v); ok {
					return key, true
				}
			}
		}
	}
	q := r.URL.Query()
	for _, k := range names {
		if v := q.Get(k); v != "" {
			if key, ok := decodeKey(v); ok {
				return key, true
			}
		}
	}
	return [32]byte{}, false
}

func decodeKey(s string) ([32]byte, bool) {
	var key [32]byte
	b, err := hex.DecodeString(s)
	if err != nil {
		b, err = base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
		if err != nil {
			b, err = base64.RawStdEncoding.DecodeString(strings.TrimRight(s, "="))
		}
	}
	if err != nil || len(b) != 32 {
		return key, false
	}
	copy(key[:], b)
	return key, true
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
