package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gologin/pkg/chrome"
	"gologin/pkg/config"
	"gologin/pkg/hdx"
	"gologin/pkg/profile"
	"gologin/pkg/resource"
	"gologin/pkg/store"
)

// fakeHDX serves the fingerprint sample; fail(n) decides, per 1-based request number,
// whether the server answers 503 (a transient failure the client retries once).
func fakeHDX(t *testing.T, fail func(n int64) bool) (*hdx.Client, *atomic.Int64) {
	t.Helper()
	sample, err := os.ReadFile("internal/gologin/testdata/fingerprint-sample.json")
	if err != nil {
		t.Fatal(err)
	}
	var n atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fail != nil && fail(n.Add(1)) {
			w.WriteHeader(http.StatusServiceUnavailable)
			w.Write([]byte(`{"success":false,"message":"down"}`))
			return
		}
		w.Write(sample)
	}))
	t.Cleanup(srv.Close)
	return hdx.New(srv.URL, nil), &n
}

func newTestApp(t *testing.T, client *hdx.Client) *App {
	t.Helper()
	root := t.TempDir()
	paths := config.Paths{
		Root: root, DB: filepath.Join(root, "app.db"), Profiles: filepath.Join(root, "profiles"),
		Browsers: filepath.Join(root, "browsers"),
	}
	if err := os.MkdirAll(paths.Profiles, 0o755); err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(paths.DB)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return &App{
		ctx: context.Background(), paths: paths, store: st, hdx: client,
		resolver:     chrome.NewBinaryResolver(paths, resource.HDXSource{Client: client}),
		running:      func() []profile.RunningInfo { return nil },
		retryBackoff: time.Millisecond,
	}
}

func countProfiles(t *testing.T, a *App) int {
	t.Helper()
	_, total, err := a.store.ListProfiles(context.Background(), store.ProfileFilter{})
	if err != nil {
		t.Fatal(err)
	}
	return total
}

func TestCreateProfileFingerprintFailureInsertsNothing(t *testing.T) {
	// A fingerprint-less reply is the server's "null fingerprint" case.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"success":true,"data":{"value":{"canvas":1},"fingerprint":null}}`))
	}))
	defer srv.Close()
	a := newTestApp(t, hdx.New(srv.URL, nil))

	_, err := a.CreateProfile(CreateProfileInput{Name: "p1"})
	if err == nil {
		t.Fatal("expected an error")
	}
	if strings.Contains(err.Error(), "hdx:") {
		t.Fatalf("error should be human-readable, got %q", err)
	}
	if n := countProfiles(t, a); n != 0 {
		t.Fatalf("profiles in DB = %d, want 0", n)
	}
}

func TestCreateProfileStoresFingerprint(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	p, err := a.CreateProfile(CreateProfileInput{Name: "  p1  ", Tags: []string{"a", "a", " "}})
	if err != nil {
		t.Fatal(err)
	}
	got, err := a.GetProfile(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "p1" || len(got.GLID) != 24 || got.FpSourceID != "20253" || len(got.Tags) != 1 {
		t.Fatalf("unexpected profile: %+v", got)
	}
}

func TestBulkRoundRobinProxies(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	res, err := a.CreateProfilesBulk(BulkCreateInput{
		Count: 5, NamePrefix: "bulk-", StartIndex: 1,
		Proxies: []string{"1.1.1.1:80", "2.2.2.2:80"},
	})
	if err != nil || res.Created != 5 || len(res.Failed) != 0 {
		t.Fatalf("res=%+v err=%v", res, err)
	}
	for i, id := range res.IDs {
		p, _ := a.GetProfile(id)
		want := []string{"1.1.1.1:80", "2.2.2.2:80"}[i%2]
		if p.ProxyStr != want || p.Name != "bulk-"+string(rune('1'+i)) {
			t.Fatalf("profile %d: name=%q proxy=%q, want proxy %q", i, p.Name, p.ProxyStr, want)
		}
	}
}

func TestBulkReportsNetworkFailuresByIndex(t *testing.T) {
	// Sequential generation: item i succeeds in 1 request; a failing item burns 2 (try + retry).
	// Requests 1-3 serve items 0-2; requests 4-5 fail item 3; 6 serves item 4; 7-8 fail item 5.
	failing := map[int64]bool{4: true, 5: true, 7: true, 8: true}
	client, _ := fakeHDX(t, func(n int64) bool { return failing[n] })
	a := newTestApp(t, client)
	a.fpConcurrency = 1

	res, err := a.CreateProfilesBulk(BulkCreateInput{Count: 6, NamePrefix: "p"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Created != 4 || len(res.Failed) != 2 || res.Failed[0].Index != 3 || res.Failed[1].Index != 5 {
		t.Fatalf("res=%+v", res)
	}
	if strings.Contains(res.Failed[0].Error, "503") || strings.Contains(res.Failed[0].Error, "hdx") {
		t.Fatalf("raw network error leaked: %q", res.Failed[0].Error)
	}
	if n := countProfiles(t, a); n != 4 {
		t.Fatalf("profiles in DB = %d, want 4", n)
	}
}

func TestBulkRetriesOnceOnTransientError(t *testing.T) {
	client, _ := fakeHDX(t, func(n int64) bool { return n == 1 })
	a := newTestApp(t, client)
	res, err := a.CreateProfilesBulk(BulkCreateInput{Count: 1, NamePrefix: "p"})
	if err != nil || res.Created != 1 {
		t.Fatalf("res=%+v err=%v", res, err)
	}
}

func TestBulkRejectsOversizedCount(t *testing.T) {
	client, calls := fakeHDX(t, nil)
	a := newTestApp(t, client)
	if _, err := a.CreateProfilesBulk(BulkCreateInput{Count: maxBulkCount + 1, NamePrefix: "p"}); err == nil {
		t.Fatal("expected error")
	}
	if calls.Load() != 0 {
		t.Fatal("no fingerprint should be requested for a rejected request")
	}
}

func TestImportProfilesFailureIndexIsInputLine(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	res, err := a.ImportProfiles([]string{"alpha|1.1.1.1:80", "", "beta|not a proxy", "gamma"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Created != 2 || len(res.Failed) != 1 || res.Failed[0].Index != 2 {
		t.Fatalf("res=%+v", res)
	}
}

func TestImportProxiesCountsDuplicatesAndInvalid(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	text := "1.1.1.1:80\n1.1.1.1:80\nsocks5://u:p@2.2.2.2:1080\ngarbage\n\n"
	res, err := a.ImportProxies(text)
	if err != nil {
		t.Fatal(err)
	}
	if res != (ProxyImportResult{Inserted: 2, Dup: 1, Invalid: 1}) {
		t.Fatalf("res=%+v", res)
	}
	again, _ := a.ImportProxies("1.1.1.1:80")
	if again.Inserted != 0 || again.Dup != 1 {
		t.Fatalf("re-import: %+v", again)
	}
}

func TestDeleteProfilesPermanentlyBlockedWhileRunning(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	p, _ := a.CreateProfile(CreateProfileInput{Name: "p"})
	dir := a.paths.ProfileDir(p.GLID)
	os.MkdirAll(dir, 0o755)
	a.running = func() []profile.RunningInfo { return []profile.RunningInfo{{ID: p.ID, Status: profile.StatusRunning}} }

	if err := a.DeleteProfilesPermanently([]int64{p.ID}); err == nil {
		t.Fatal("expected refusal while running")
	}
	if _, err := os.Stat(dir); err != nil {
		t.Fatal("profile folder must survive a refused delete")
	}
	if _, err := a.GetProfile(p.ID); err != nil {
		t.Fatal("profile row must survive a refused delete")
	}

	a.running = func() []profile.RunningInfo { return nil }
	if err := a.DeleteProfilesPermanently([]int64{p.ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("profile folder should be gone")
	}
	if _, err := a.GetProfile(p.ID); err == nil {
		t.Fatal("profile row should be gone")
	}
}

func TestDeleteProfilesPermanentlyNeverLeavesProfilesRoot(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	victim := filepath.Join(a.paths.Root, "precious")
	os.MkdirAll(victim, 0o755)
	// A corrupted gl_id that would resolve outside the profiles dir.
	p, err := a.store.CreateProfile(context.Background(), store.Profile{Name: "evil", GLID: "../precious"})
	if err != nil {
		t.Fatal(err)
	}
	if err := a.DeleteProfilesPermanently([]int64{p.ID}); err == nil {
		t.Fatal("expected refusal")
	}
	if _, err := os.Stat(victim); err != nil {
		t.Fatal("directory outside profiles root was touched")
	}
}

func TestRegenerateFingerprintBlockedWhileRunning(t *testing.T) {
	client, calls := fakeHDX(t, nil)
	a := newTestApp(t, client)
	p, _ := a.CreateProfile(CreateProfileInput{Name: "p"})
	before := calls.Load()
	a.running = func() []profile.RunningInfo { return []profile.RunningInfo{{ID: p.ID, Status: profile.StatusLoading}} }
	if _, err := a.RegenerateFingerprint(p.ID); err == nil {
		t.Fatal("expected refusal while running")
	}
	if calls.Load() != before {
		t.Fatal("no fingerprint should be fetched for a running profile")
	}
}

func TestDeleteBrowserBlockedWhenRunningProfileUsesIt(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	dir := a.paths.BrowserVersionDir("1.2.3")
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "chrome.exe"), nil, 0o644)

	a.running = func() []profile.RunningInfo {
		return []profile.RunningInfo{{ID: 1, Status: profile.StatusRunning, Version: "1.2.3"}}
	}
	if err := a.DeleteBrowser("1.2.3"); err == nil {
		t.Fatal("expected refusal")
	}
	if _, err := os.Stat(dir); err != nil {
		t.Fatal("browser folder must survive")
	}

	a.running = func() []profile.RunningInfo {
		return []profile.RunningInfo{{ID: 1, Status: profile.StatusRunning, Version: "9.9.9"}}
	}
	if err := a.DeleteBrowser("1.2.3"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("browser folder should be deleted")
	}
}

func TestDeleteBrowserRejectsPathTraversal(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	keep := filepath.Join(a.paths.Root, "keep")
	os.MkdirAll(keep, 0o755)
	for _, v := range []string{"..", "../..", `..\keep`, "a/b", ""} {
		if err := a.DeleteBrowser(v); err == nil {
			t.Fatalf("version %q should be rejected", v)
		}
	}
	if _, err := os.Stat(keep); err != nil {
		t.Fatal("directory outside browsers root was touched")
	}
}

func TestListBrowserVersionsOfflineFallsBackToInstalled(t *testing.T) {
	client, _ := fakeHDX(t, func(int64) bool { return true }) // every request fails
	a := newTestApp(t, client)
	dir := a.paths.BrowserVersionDir("1.2.3")
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "chrome.exe"), nil, 0o644)

	vs, err := a.ListBrowserVersions()
	if err != nil {
		t.Fatal(err)
	}
	if len(vs) != 1 || vs[0].Version != "1.2.3" || !vs[0].Installed || !vs[0].Offline {
		t.Fatalf("vs=%+v", vs)
	}
}

func TestProxyIDOverridesProxyStrOnUpdate(t *testing.T) {
	client, _ := fakeHDX(t, nil)
	a := newTestApp(t, client)
	px, err := a.CreateProxy(ProxyInput{Address: "3.3.3.3:80"})
	if err != nil {
		t.Fatal(err)
	}
	p, _ := a.CreateProfile(CreateProfileInput{Name: "p", ProxyStr: "1.1.1.1:80"})
	got, err := a.UpdateProfile(p.ID, UpdateProfileInput{ProxyID: &px.ID})
	if err != nil {
		t.Fatal(err)
	}
	if got.ProxyID == nil || *got.ProxyID != px.ID || got.ProxyStr != "" {
		t.Fatalf("got proxyId=%v proxyStr=%q", got.ProxyID, got.ProxyStr)
	}
	if _, err := a.CreateProxy(ProxyInput{Address: "bad", Scheme: "ftp"}); err == nil {
		t.Fatal("invalid scheme must be rejected")
	}
}
