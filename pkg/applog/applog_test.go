package applog

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Logs must never grow without bound: past the size limit the old content
// moves to app.log.N and only `keep` rotated files survive.
func TestRotationKeepsBoundedHistory(t *testing.T) {
	dir := t.TempDir()
	rf, err := newRotatingFile(filepath.Join(dir, FileName), 100, 2)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = rf.f.Close() })
	line := strings.Repeat("x", 60) + "\n"
	for i := 0; i < 10; i++ {
		if _, err := rf.Write([]byte(line)); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"app.log", "app.log.1", "app.log.2"} {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Errorf("%s missing: %v", name, err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "app.log.3")); err == nil {
		t.Error("app.log.3 should not exist when keep=2")
	}
	st, _ := os.Stat(filepath.Join(dir, FileName))
	if st.Size() > 100 {
		t.Errorf("active log exceeds limit: %d", st.Size())
	}
}
