package chrome

import "os/exec"

// ChromeArgs holds all arguments needed to launch a Chrome instance.
type ChromeArgs struct {
	UserDataDir   string
	UserAgent     string
	ProxyServer   string // protocol://host:port
	WebGLVendor   string
	WebGLRenderer string
	Extensions    []string          // paths to extension dirs
	ExtraArgs     map[string]string // any additional flags (keyed)
	Extra         []string          // raw flags appended verbatim, preserving order
}

// LaunchResult holds information about a launched Chrome process.
type LaunchResult struct {
	PID int
	Cmd *exec.Cmd
	// Job owns the whole process tree: Terminate kills every child, and the
	// tree dies with the app because the job is kill-on-close.
	Job *ProcessJob
}
