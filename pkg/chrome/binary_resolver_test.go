package chrome

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"

	"gologin/pkg/config"
	"gologin/pkg/resource"
)

type fakeSource struct {
	items     []resource.BrowserItem
	serverURL string
	urlCalls  atomic.Int32
}

func (f *fakeSource) BrowserVersions(ctx context.Context) ([]resource.BrowserItem, error) {
	return f.items, nil
}

func (f *fakeSource) BrowserDownloadURL(ctx context.Context, fileKey string) (string, int64, error) {
	f.urlCalls.Add(1)
	return f.serverURL + "/" + fileKey, 0, nil
}

func fakeZip(t *testing.T) []byte {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, _ := zw.Create("chrome.exe")
	w.Write([]byte("fake"))
	zw.Close()
	return buf.Bytes()
}

func newResolver(t *testing.T) (*BinaryResolver, *fakeSource, config.Paths) {
	archive := fakeZip(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(archive)
	}))
	t.Cleanup(srv.Close)

	root := t.TempDir()
	paths := config.Paths{Browsers: filepath.Join(root, "browsers"), Temp: filepath.Join(root, "temp")}
	src := &fakeSource{
		serverURL: srv.URL,
		items: []resource.BrowserItem{
			{Version: "2.0.0", FileKey: "k2"},
			{Version: "1.0.0", FileKey: "k1"},
		},
	}
	return NewBinaryResolver(paths, src), src, paths
}

func TestResolve_EmptyVersionInstallsNewest(t *testing.T) {
	r, _, paths := newResolver(t)
	got, err := r.Resolve(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(paths.Browsers, "orbita_browser", "2.0.0", "chrome.exe")
	if got.Path != want || got.Version != "2.0.0" {
		t.Fatalf("got %+v, want path %s version 2.0.0", got, want)
	}
	if _, err := os.Stat(want); err != nil {
		t.Fatalf("chrome.exe not installed: %v", err)
	}
}

func TestResolve_ConcurrentCallsDownloadOnce(t *testing.T) {
	r, src, _ := newResolver(t)
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := r.Resolve(context.Background(), "1.0.0"); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if n := src.urlCalls.Load(); n != 1 {
		t.Fatalf("download URL requested %d times, want 1", n)
	}
}

func TestResolve_AlreadyInstalledSkipsDownload(t *testing.T) {
	r, src, paths := newResolver(t)
	dir := paths.BrowserVersionDir("1.0.0")
	os.MkdirAll(dir, 0755)
	os.WriteFile(filepath.Join(dir, "chrome.exe"), []byte("x"), 0644)

	if _, err := r.Resolve(context.Background(), "1.0.0"); err != nil {
		t.Fatal(err)
	}
	if src.urlCalls.Load() != 0 {
		t.Fatal("must not download when chrome.exe exists")
	}
	installed, err := r.ListInstalled()
	if err != nil || len(installed) != 1 || installed[0] != "1.0.0" {
		t.Fatalf("ListInstalled = %v, %v", installed, err)
	}
}

func TestResolve_UnknownVersionErrors(t *testing.T) {
	r, _, _ := newResolver(t)
	if _, err := r.Resolve(context.Background(), "0.0.1"); err == nil {
		t.Fatal("expected error for version absent from source")
	}
}

// One profile's open being cancelled mid-download must not fail another
// profile waiting on the same browser version.
func TestResolve_CancelledCallerDoesNotFailSharedDownload(t *testing.T) {
	archive := fakeZip(t)
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-release
		w.Write(archive)
	}))
	t.Cleanup(srv.Close)
	root := t.TempDir()
	paths := config.Paths{Browsers: filepath.Join(root, "browsers"), Temp: filepath.Join(root, "temp")}
	src := &fakeSource{serverURL: srv.URL, items: []resource.BrowserItem{{Version: "1.0.0", FileKey: "k1"}}}
	r := NewBinaryResolver(paths, src)

	firstCtx, cancelFirst := context.WithCancel(context.Background())
	firstErr := make(chan error, 1)
	go func() {
		_, err := r.Resolve(firstCtx, "1.0.0")
		firstErr <- err
	}()
	for src.urlCalls.Load() == 0 { // wait until the shared download is in flight
		runtime.Gosched()
	}
	secondErr := make(chan error, 1)
	go func() {
		_, err := r.Resolve(context.Background(), "1.0.0")
		secondErr <- err
	}()

	cancelFirst()
	if err := <-firstErr; err == nil {
		t.Fatal("cancelled caller should return an error")
	}
	close(release)
	if err := <-secondErr; err != nil {
		t.Fatalf("second caller failed because the first cancelled: %v", err)
	}
}
