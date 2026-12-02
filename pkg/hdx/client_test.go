package hdx

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func serve(t *testing.T, status int, body string) *Client {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return New(srv.URL, nil)
}

func TestClientGenerateFingerprint(t *testing.T) {
	sample, err := os.ReadFile("../../internal/gologin/testdata/fingerprint-sample.json")
	if err != nil {
		t.Fatal(err)
	}
	fp, err := serve(t, 200, string(sample)).GenerateFingerprint(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if fp.SourceID != "20253" || !strings.Contains(string(fp.Raw), `"navigator"`) || !strings.Contains(string(fp.Value), `"canvas"`) {
		t.Fatalf("bad fingerprint: id=%q", fp.SourceID)
	}
}

func TestClientNullFingerprintRejected(t *testing.T) {
	for name, body := range map[string]string{
		"null fingerprint": `{"success":true,"data":{"value":{"canvas":1},"fingerprint":null}}`,
		"no navigator":     `{"success":true,"data":{"value":{"canvas":1},"fingerprint":{"id":"1","raw_data":{"os":"win"}}}}`,
	} {
		_, err := serve(t, 200, body).GenerateFingerprint(context.Background())
		if !errors.Is(err, ErrNoFingerprint) {
			t.Fatalf("%s: err = %v, want ErrNoFingerprint", name, err)
		}
	}
}

func TestClientBrowserVersionsActiveGologinOnly(t *testing.T) {
	body := `{"success":true,"data":{"gpmlogin":[{"id":"9","version":"1.0","active":true}],"gologin":[
	{"id":"830422290167500800","version":"157.0.8103.39","browser_type":"gologin","file_name":"gologin.zip","file_key":"browser_gologin/157.0.8103.39/gologin.zip","active":true},
	{"id":5,"version":"156.0.1.1","file_key":"k2","active":false},
	{"id":"4","version":"155.0.1.1","file_key":"k3","active":true}]}}`
	items, err := serve(t, 200, body).BrowserVersions(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 || items[0].Version != "157.0.8103.39" || items[1].Version != "155.0.1.1" {
		t.Fatalf("items = %+v", items)
	}
	if items[0].ID != 830422290167500800 || items[0].FileKey != "browser_gologin/157.0.8103.39/gologin.zip" {
		t.Fatalf("item0 = %+v", items[0])
	}
}

func TestClientBrowserDownloadURL(t *testing.T) {
	var gotBody, gotUA string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotBody, gotUA = string(b), r.Header.Get("User-Agent")
		_, _ = io.WriteString(w, `{"success":true,"data":{"file_key":"k","signed_url":"https://x.example/k?sig=1","content_length":42}}`)
	}))
	defer srv.Close()
	s, err := New(srv.URL, nil).BrowserDownloadURL(context.Background(), "k")
	if err != nil {
		t.Fatal(err)
	}
	if s.ContentLength != 42 || s.SignedURL == "" || gotBody != `{"file_key":"k"}` || !strings.HasPrefix(gotUA, "gologin-desktop/") {
		t.Fatalf("s=%+v body=%s ua=%s", s, gotBody, gotUA)
	}
}

func TestClientEnvelopeErrors(t *testing.T) {
	cases := map[string]struct {
		status int
		body   string
		code   string
	}{
		"success false on 200": {200, `{"success":false,"code":"E1","message":"nope"}`, "E1"},
		"4xx envelope":         {404, `{"success":false,"error":"Not Found","message":"missing"}`, ""},
		"5xx html":             {502, `<html>bad gateway</html>`, ""},
	}
	for name, c := range cases {
		_, err := serve(t, c.status, c.body).BrowserVersions(context.Background())
		var ae *APIError
		if !errors.As(err, &ae) {
			t.Fatalf("%s: err = %v, want *APIError", name, err)
		}
		if ae.HTTPStatus != c.status || ae.Code != c.code || ae.Message == "" {
			t.Fatalf("%s: %+v", name, ae)
		}
	}
}
