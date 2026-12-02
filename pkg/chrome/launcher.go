package chrome

import (
	"context"
	"fmt"
	"log"
	"os/exec"
	"strings"

	"gologin/pkg/system"
)

type Launcher interface {
	Launch(ctx context.Context, args ChromeArgs) (*LaunchResult, error)
}

type launcher struct {
	chromePath string
}

func NewLauncher(chromePath string) Launcher {
	return &launcher{chromePath: chromePath}
}

// Launch starts the browser inside a kill-on-close job object. ctx only gates
// the start: the browser's lifetime is owned by the returned Job, not by ctx.
func (l *launcher) Launch(ctx context.Context, args ChromeArgs) (*LaunchResult, error) {
	select {
	case <-ctx.Done():
		return nil, fmt.Errorf("launch cancelled: %w", ctx.Err())
	default:
	}

	flags := BuildArgs(args)
	log.Printf("[chrome] launching %q with %d flags: %s", l.chromePath, len(flags), strings.Join(redactFlags(flags), " "))
	cmd := exec.Command(l.chromePath, flags...)
	cmd.Stdout = nil
	cmd.Stderr = nil

	job, err := startInJob(cmd)
	if err != nil {
		return nil, fmt.Errorf("start chrome at %s: %w", l.chromePath, err)
	}

	log.Printf("[chrome] started pid=%d", cmd.Process.Pid)

	// Keep the browser out of Windows EcoQoS throttling; never fail the launch.
	if err := system.ApplyToProcess(cmd.Process.Pid); err != nil {
		log.Printf("[chrome] anti-throttle pid=%d: %v", cmd.Process.Pid, err)
	}

	return &LaunchResult{PID: cmd.Process.Pid, Cmd: cmd, Job: job}, nil
}

// redactFlags hides proxy credentials from the launch log.
func redactFlags(flags []string) []string {
	out := make([]string, len(flags))
	for i, f := range flags {
		if v, ok := strings.CutPrefix(f, "--proxy-server="); ok {
			if at := strings.LastIndex(v, "@"); at >= 0 {
				scheme := ""
				if s := strings.Index(v, "://"); s >= 0 && s < at {
					scheme = v[:s+3]
				}
				f = "--proxy-server=" + scheme + "***@" + v[at+1:]
			}
		}
		out[i] = f
	}
	return out
}
