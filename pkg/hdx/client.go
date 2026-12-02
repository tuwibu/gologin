// Package hdx is a minimal client for the public HDX storage/fingerprint
// endpoints. It sends no credentials and no user-identifying data.
package hdx

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// DefaultBaseURL is the production HDX API.
const DefaultBaseURL = "https://api-hdx.multiprofile.net"

const (
	userAgent      = "gologin-desktop/dev"
	defaultTimeout = 30 * time.Second
	maxBody        = 8 << 20
)

// ErrNoFingerprint is returned when the server has no usable fingerprint.
var ErrNoFingerprint = errors.New("hdx: no fingerprint available")

// APIError is a failed call: an envelope with success=false, or a non-2xx
// reply that is not a valid envelope.
type APIError struct {
	HTTPStatus int
	Code       string
	Message    string
}

func (e *APIError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("hdx: http %d %s: %s", e.HTTPStatus, e.Code, e.Message)
	}
	return fmt.Sprintf("hdx: http %d: %s", e.HTTPStatus, e.Message)
}

// StorageItem is one downloadable browser build.
type StorageItem struct {
	ID          int64  `json:"id"`
	Version     string `json:"version"`
	BrowserType string `json:"browser_type"`
	FileName    string `json:"file_name"`
	FileKey     string `json:"file_key"`
	Active      bool   `json:"active"`
}

// UnmarshalJSON accepts id as a JSON number or a numeric string (the server
// sends bigint ids as strings).
func (s *StorageItem) UnmarshalJSON(b []byte) error {
	type plain StorageItem
	aux := struct {
		*plain
		ID json.Number `json:"id"`
	}{plain: (*plain)(s)}
	if err := json.Unmarshal(b, &aux); err != nil {
		return err
	}
	if aux.ID != "" {
		id, err := strconv.ParseInt(string(aux.ID), 10, 64)
		if err != nil {
			return fmt.Errorf("hdx: bad storage id %q: %w", aux.ID, err)
		}
		s.ID = id
	}
	return nil
}

// SignedURL is a short-lived download link. Never log SignedURL: its query
// string carries the signature.
type SignedURL struct {
	FileKey       string `json:"file_key"`
	SignedURL     string `json:"signed_url"`
	ContentLength int64  `json:"content_length"`
}

// Fingerprint is a server-generated fingerprint snapshot.
type Fingerprint struct {
	Value    json.RawMessage // data.value
	Raw      json.RawMessage // data.fingerprint.raw_data
	SourceID string          // data.fingerprint.id
}

// Client talks to the HDX API.
type Client struct {
	baseURL string
	http    *http.Client
}

// New returns a client; a nil httpClient gets a 30s timeout.
func New(baseURL string, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: defaultTimeout}
	}
	return &Client{baseURL: strings.TrimRight(baseURL, "/"), http: httpClient}
}

type envelope struct {
	Success bool            `json:"success"`
	Data    json.RawMessage `json:"data"`
	Message string          `json:"message"`
	Error   string          `json:"error"`
	Code    string          `json:"code"`
}

// do performs the request and returns the unwrapped data payload.
func (c *Client) do(ctx context.Context, method, path string, body any) (json.RawMessage, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, rd)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		return nil, err
	}

	var env envelope
	if jerr := json.Unmarshal(raw, &env); jerr != nil {
		return nil, &APIError{HTTPStatus: resp.StatusCode, Message: "unexpected response: " + snippet(raw)}
	}
	if !env.Success || resp.StatusCode < 200 || resp.StatusCode > 299 {
		msg := env.Message
		if msg == "" {
			msg = env.Error
		}
		if msg == "" {
			msg = http.StatusText(resp.StatusCode)
		}
		return nil, &APIError{HTTPStatus: resp.StatusCode, Code: env.Code, Message: msg}
	}
	return env.Data, nil
}

func snippet(b []byte) string {
	s := strings.TrimSpace(string(b))
	if len(s) > 120 {
		s = s[:120]
	}
	return s
}

// GenerateFingerprint fetches a fresh Windows gologin fingerprint.
func (c *Client) GenerateFingerprint(ctx context.Context) (Fingerprint, error) {
	data, err := c.do(ctx, http.MethodGet, "/api/profiles/generate-fingerprint?browser=gologin&os=Win", nil)
	if err != nil {
		return Fingerprint{}, err
	}
	var d struct {
		Value       json.RawMessage `json:"value"`
		Fingerprint *struct {
			ID      json.RawMessage `json:"id"`
			RawData json.RawMessage `json:"raw_data"`
		} `json:"fingerprint"`
	}
	if err := json.Unmarshal(data, &d); err != nil {
		return Fingerprint{}, fmt.Errorf("hdx: decode fingerprint: %w", err)
	}
	if d.Fingerprint == nil || len(d.Value) == 0 || string(d.Value) == "null" {
		return Fingerprint{}, ErrNoFingerprint
	}
	var raw struct {
		Navigator json.RawMessage `json:"navigator"`
	}
	if err := json.Unmarshal(d.Fingerprint.RawData, &raw); err != nil || len(raw.Navigator) == 0 || string(raw.Navigator) == "null" {
		return Fingerprint{}, ErrNoFingerprint
	}
	return Fingerprint{
		Value:    d.Value,
		Raw:      d.Fingerprint.RawData,
		SourceID: strings.Trim(string(d.Fingerprint.ID), `"`),
	}, nil
}

// BrowserVersions lists active gologin builds in server order (newest first).
func (c *Client) BrowserVersions(ctx context.Context) ([]StorageItem, error) {
	data, err := c.do(ctx, http.MethodGet, "/api/storages/versions", nil)
	if err != nil {
		return nil, err
	}
	var d struct {
		Gologin []StorageItem `json:"gologin"`
	}
	if err := json.Unmarshal(data, &d); err != nil {
		return nil, fmt.Errorf("hdx: decode versions: %w", err)
	}
	out := make([]StorageItem, 0, len(d.Gologin))
	for _, it := range d.Gologin {
		if it.Active {
			out = append(out, it)
		}
	}
	return out, nil
}

// BrowserDownloadURL exchanges a file key for a signed download URL.
func (c *Client) BrowserDownloadURL(ctx context.Context, fileKey string) (SignedURL, error) {
	data, err := c.do(ctx, http.MethodPost, "/api/storages/browser", map[string]string{"file_key": fileKey})
	if err != nil {
		return SignedURL{}, err
	}
	var s SignedURL
	if err := json.Unmarshal(data, &s); err != nil {
		return SignedURL{}, fmt.Errorf("hdx: decode download url: %w", err)
	}
	if s.SignedURL == "" {
		return SignedURL{}, &APIError{HTTPStatus: http.StatusOK, Message: "empty signed_url"}
	}
	return s, nil
}
