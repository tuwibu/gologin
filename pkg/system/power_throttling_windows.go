//go:build windows

// Package-level anti-throttle: opts processes out of Windows EcoQoS
// ("Efficiency Mode") and pins a normal priority class. Windows heuristically
// throttles background/occluded processes onto E-cores at reduced clocks;
// a profile manager driving many browser children must not be demoted, and
// children must not inherit a demoted priority from a throttled parent chain.
package system

import (
	"fmt"
	"log"
	"unsafe"

	"golang.org/x/sys/windows"
)

// PROCESS_POWER_THROTTLING_STATE (processthreadsapi.h). StateMask=0 with a bit
// set in ControlMask force-DISABLES that throttling mechanism (HighQoS).
type processPowerThrottlingState struct {
	Version     uint32
	ControlMask uint32
	StateMask   uint32
}

const (
	processPowerThrottlingCurrentVersion = 1
	// PROCESS_POWER_THROTTLING_EXECUTION_SPEED — EcoQoS on/off.
	powerThrottlingExecutionSpeed = 0x1
	// PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION — Win11 timer coalescing.
	powerThrottlingIgnoreTimerResolution = 0x4
	// ProcessPowerThrottling PROCESS_INFORMATION_CLASS value for
	// SetProcessInformation.
	processPowerThrottlingClass = 4
)

// SetProcessInformation is not wrapped by x/sys/windows — resolve lazily.
// Missing on < Win10 21H2: the call fails and we log-only.
var procSetProcessInformation = windows.NewLazySystemDLL("kernel32.dll").NewProc("SetProcessInformation")

func disableEcoQoS(h windows.Handle) error {
	state := processPowerThrottlingState{
		Version:     processPowerThrottlingCurrentVersion,
		ControlMask: powerThrottlingExecutionSpeed | powerThrottlingIgnoreTimerResolution,
		StateMask:   0,
	}
	r1, _, err := procSetProcessInformation.Call(
		uintptr(h),
		uintptr(processPowerThrottlingClass),
		uintptr(unsafe.Pointer(&state)),
		uintptr(unsafe.Sizeof(state)),
	)
	if r1 == 0 {
		return fmt.Errorf("SetProcessInformation(ProcessPowerThrottling): %w", err)
	}
	return nil
}

func applyToHandle(h windows.Handle) error {
	var firstErr error
	if err := disableEcoQoS(h); err != nil {
		firstErr = err
	}
	// Pin NORMAL even if EcoQoS opt-out failed — guards against a below-normal
	// class inherited from a throttled parent chain.
	if err := windows.SetPriorityClass(h, windows.NORMAL_PRIORITY_CLASS); err != nil && firstErr == nil {
		firstErr = fmt.Errorf("SetPriorityClass: %w", err)
	}
	return firstErr
}

// ApplySelf opts the current process out of EcoQoS and pins normal priority.
// Call once at startup. Failures are non-fatal by contract — log-only.
func ApplySelf() {
	if err := applyToHandle(windows.CurrentProcess()); err != nil {
		log.Printf("[anti-throttle] self: %v", err)
		return
	}
	log.Printf("[anti-throttle] self: EcoQoS disabled, priority pinned")
}

// ApplyToProcess opts a spawned child (browser) out of EcoQoS and pins normal
// priority. Never fails the launch — errors are logged by the caller.
func ApplyToProcess(pid int) error {
	h, err := windows.OpenProcess(windows.PROCESS_SET_INFORMATION, false, uint32(pid))
	if err != nil {
		return fmt.Errorf("OpenProcess(%d): %w", pid, err)
	}
	defer windows.CloseHandle(h)
	return applyToHandle(h)
}
