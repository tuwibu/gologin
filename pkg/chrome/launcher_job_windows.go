//go:build windows

package chrome

import (
	"fmt"
	"os/exec"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// ProcessJob is a Windows Job Object holding one browser's process tree.
// JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE makes the OS kill every process in the
// job when the last handle closes — including when this app crashes — so no
// orphaned renderer/GPU/network child survives.
type ProcessJob struct {
	mu sync.Mutex
	h  windows.Handle
}

// NtResumeProcess resumes every thread of a process; os/exec does not expose
// the primary thread handle that ResumeThread would need.
var procNtResumeProcess = windows.NewLazySystemDLL("ntdll.dll").NewProc("NtResumeProcess")

// startInJob starts cmd suspended, puts it in a fresh kill-on-close job, then
// resumes it. Starting suspended closes the window in which the browser could
// spawn a child before the assignment and that child would escape the job.
func startInJob(cmd *exec.Cmd) (*ProcessJob, error) {
	job, err := newProcessJob()
	if err != nil {
		return nil, err
	}
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_SUSPENDED
	if err := cmd.Start(); err != nil {
		job.Close()
		return nil, err
	}
	fail := func(err error) (*ProcessJob, error) {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		job.Close()
		return nil, err
	}
	ph, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE|windows.PROCESS_SUSPEND_RESUME,
		false, uint32(cmd.Process.Pid))
	if err != nil {
		return fail(fmt.Errorf("OpenProcess(%d): %w", cmd.Process.Pid, err))
	}
	defer windows.CloseHandle(ph)
	if err := windows.AssignProcessToJobObject(job.h, ph); err != nil {
		return fail(fmt.Errorf("AssignProcessToJobObject: %w", err))
	}
	if status, _, _ := procNtResumeProcess.Call(uintptr(ph)); status != 0 {
		return fail(fmt.Errorf("NtResumeProcess: NTSTATUS 0x%x", status))
	}
	return job, nil
}

func newProcessJob() (*ProcessJob, error) {
	h, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, fmt.Errorf("CreateJobObject: %w", err)
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
	info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(h, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
		windows.CloseHandle(h)
		return nil, fmt.Errorf("SetInformationJobObject: %w", err)
	}
	return &ProcessJob{h: h}, nil
}

// Terminate kills every process in the job. No-op once closed.
func (j *ProcessJob) Terminate() error {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.h == 0 {
		return nil
	}
	if err := windows.TerminateJobObject(j.h, 1); err != nil {
		return fmt.Errorf("TerminateJobObject: %w", err)
	}
	return nil
}

// Close releases the job handle; kill-on-close takes down any process still in
// it. Safe to call more than once.
func (j *ProcessJob) Close() error {
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.h == 0 {
		return nil
	}
	err := windows.CloseHandle(j.h)
	j.h = 0
	return err
}
