//go:build !windows

package chrome

import (
	"os"
	"os/exec"
	"sync"
)

// ProcessJob is the non-Windows stand-in: there is no job object, so the tree
// is approximated by the main process only.
type ProcessJob struct {
	mu   sync.Mutex
	proc *os.Process
}

func startInJob(cmd *exec.Cmd) (*ProcessJob, error) {
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &ProcessJob{proc: cmd.Process}, nil
}

// Terminate kills the main process.
func (j *ProcessJob) Terminate() error {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.proc == nil {
		return nil
	}
	return j.proc.Kill()
}

// Close drops the reference; it does not kill anything off Windows.
func (j *ProcessJob) Close() error {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.proc = nil
	return nil
}
