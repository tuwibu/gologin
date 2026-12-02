package config

import (
	"os"
	"path/filepath"
	"testing"
)

// Data lives next to the executable when that directory is writable.
func TestResolveInPrefersExeDir(t *testing.T) {
	exeDir, fb := t.TempDir(), filepath.Join(t.TempDir(), "fb")
	p, err := resolveIn(exeDir, fb)
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(exeDir, "data"); p.Root != want {
		t.Fatalf("Root = %q, want %q", p.Root, want)
	}
	for _, d := range []string{p.Profiles, p.Browsers, p.Temp, p.Logs} {
		if st, err := os.Stat(d); err != nil || !st.IsDir() {
			t.Fatalf("dir %s not created: %v", d, err)
		}
	}
	if _, err := os.Stat(filepath.Join(p.Root, ".probe")); err == nil {
		t.Fatal("probe file left behind")
	}
}

// A read-only install location (a file blocks <exeDir>/data) falls back.
func TestResolveInFallsBackWhenExeDirNotWritable(t *testing.T) {
	exeDir, fb := t.TempDir(), filepath.Join(t.TempDir(), "fb")
	if err := os.WriteFile(filepath.Join(exeDir, "data"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	p, err := resolveIn(exeDir, fb)
	if err != nil {
		t.Fatal(err)
	}
	if p.Root != fb {
		t.Fatalf("Root = %q, want fallback %q", p.Root, fb)
	}
}

func TestResolveInFailsWhenNothingWritable(t *testing.T) {
	exeDir := t.TempDir()
	blocker := filepath.Join(exeDir, "x")
	for _, f := range []string{filepath.Join(exeDir, "data"), blocker} {
		if err := os.WriteFile(f, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := resolveIn(exeDir, filepath.Join(blocker, "data")); err == nil {
		t.Fatal("expected error")
	}
}

func TestPathHelpers(t *testing.T) {
	p := newPaths(filepath.Join("r", "data"))
	if got, want := p.BrowserVersionDir("1.2"), filepath.Join("r", "data", "browsers", "orbita_browser", "1.2"); got != want {
		t.Fatalf("BrowserVersionDir = %q, want %q", got, want)
	}
	if got, want := p.ProfileDir("abc"), filepath.Join("r", "data", "profiles", "abc"); got != want {
		t.Fatalf("ProfileDir = %q, want %q", got, want)
	}
}
