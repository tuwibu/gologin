// Package applog routes slog and the standard log package into a size-rotated
// file under the data logs directory so users can send it when something fails.
package applog

import (
	"io"
	"log"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"sync"
)

const (
	// FileName is the active log file inside the logs directory.
	FileName = "app.log"
	// DefaultMaxBytes is the size at which app.log is rotated.
	DefaultMaxBytes int64 = 5 << 20
	// DefaultKeep is how many rotated files (app.log.1 ...) are retained.
	DefaultKeep = 3
)

// rotatingFile is an io.Writer that rotates by size.
type rotatingFile struct {
	mu       sync.Mutex
	path     string
	maxBytes int64
	keep     int
	f        *os.File
	size     int64
}

func newRotatingFile(path string, maxBytes int64, keep int) (*rotatingFile, error) {
	r := &rotatingFile{path: path, maxBytes: maxBytes, keep: keep}
	if err := r.open(); err != nil {
		return nil, err
	}
	return r, nil
}

func (r *rotatingFile) open() error {
	f, err := os.OpenFile(r.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return err
	}
	r.f, r.size = f, st.Size()
	return nil
}

func (r *rotatingFile) Write(b []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.size+int64(len(b)) > r.maxBytes && r.size > 0 {
		r.rotate()
	}
	n, err := r.f.Write(b)
	r.size += int64(n)
	return n, err
}

// rotate shifts app.log -> .1 -> .2 ... dropping the oldest. Failures fall
// through to keep logging into the current file rather than losing output.
func (r *rotatingFile) rotate() {
	_ = r.f.Close()
	_ = os.Remove(r.path + "." + strconv.Itoa(r.keep))
	for i := r.keep - 1; i >= 1; i-- {
		_ = os.Rename(r.path+"."+strconv.Itoa(i), r.path+"."+strconv.Itoa(i+1))
	}
	_ = os.Rename(r.path, r.path+".1")
	if err := r.open(); err != nil {
		// Reopen in append mode failed (e.g. rename blocked): last resort, truncate.
		f, terr := os.OpenFile(r.path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if terr != nil {
			return
		}
		r.f, r.size = f, 0
	}
}

// Setup installs a JSON slog default and redirects the std log package to
// <logsDir>/app.log. When alsoStderr is true (dev) output is teed to stderr.
func Setup(logsDir string, alsoStderr bool) error {
	return setup(logsDir, alsoStderr, DefaultMaxBytes, DefaultKeep)
}

func setup(logsDir string, alsoStderr bool, maxBytes int64, keep int) error {
	rf, err := newRotatingFile(filepath.Join(logsDir, FileName), maxBytes, keep)
	if err != nil {
		return err
	}
	var w io.Writer = rf
	if alsoStderr {
		w = io.MultiWriter(rf, os.Stderr)
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(w, nil)))
	log.SetFlags(log.LstdFlags)
	log.SetOutput(w)
	return nil
}
