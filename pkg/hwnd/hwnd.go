package hwnd

import (
	"fmt"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32                       = syscall.NewLazyDLL("user32.dll")
	procSetWindowPos             = user32.NewProc("SetWindowPos")
	procSetForegroundWindow      = user32.NewProc("SetForegroundWindow")
	procFindWindowW              = user32.NewProc("FindWindowW")
	procEnumWindows              = user32.NewProc("EnumWindows")
	procGetWindowTextW           = user32.NewProc("GetWindowTextW")
	procGetWindowThreadProcessId = user32.NewProc("GetWindowThreadProcessId")
	procIsWindowVisible          = user32.NewProc("IsWindowVisible")
	procGetClassNameW            = user32.NewProc("GetClassNameW")
	procGetWindow                = user32.NewProc("GetWindow")
	procIsIconic                 = user32.NewProc("IsIconic")
	procIsZoomed                 = user32.NewProc("IsZoomed")
	procShowWindow               = user32.NewProc("ShowWindow")
	procGetWindowPlacement       = user32.NewProc("GetWindowPlacement")
	procSetWindowPlacement       = user32.NewProc("SetWindowPlacement")
)

const (
	HWND_TOP       = 0
	SWP_NOACTIVATE = 0x0010
	SWP_HIDEWINDOW = 0x0080
	SWP_SHOWWINDOW = 0x0040
	SWP_NOSIZE     = 0x0001
	SWP_NOMOVE     = 0x0002

	// GW_OWNER — the window that owns this one. Popup bubbles have an owner,
	// real top-level frames do not.
	gwOwner = 4

	// ShowWindow commands. SW_SHOWNOACTIVATE un-minimizes without stealing
	// focus; SW_RESTORE un-minimizes and activates.
	swShowNoActivate = 4
	swRestore        = 9
)

// isIconic reports whether the window is minimized. Windows parks minimized
// windows at -32000,-32000 with a 160x28 rect and ignores geometry set on
// them, so callers that position or raise a window must un-minimize first.
func isIconic(hWnd uintptr) bool {
	iconic, _, _ := procIsIconic.Call(hWnd)
	return iconic != 0
}

// isZoomed reports whether the window is maximized. A maximized window keeps
// its maximized rect no matter what SetWindowPos is told, so it has to be
// returned to the normal state before it can be tiled.
func isZoomed(hWnd uintptr) bool {
	zoomed, _, _ := procIsZoomed.Call(hWnd)
	return zoomed != 0
}

type point struct{ X, Y int32 }

type winRect struct{ Left, Top, Right, Bottom int32 }

type windowPlacement struct {
	Length           uint32
	Flags            uint32
	ShowCmd          uint32
	PtMinPosition    point
	PtMaxPosition    point
	RcNormalPosition winRect
}

// normalizeState returns a minimized or maximized window to the normal state
// WITHOUT activating it.
//
// ShowWindow has no command for this: SW_SHOWNOACTIVATE leaves a maximized
// window maximized, and SW_RESTORE clears both states but steals focus —
// unacceptable when arranging ten windows in a row. SetWindowPlacement with
// showCmd = SW_SHOWNOACTIVATE does both: it clears the state and keeps focus
// where it was. Geometry is left to the SetWindowPos that follows, which works
// in screen coordinates rather than the workspace coordinates this struct uses.
func normalizeState(hWnd uintptr) {
	if !isIconic(hWnd) && !isZoomed(hWnd) {
		return
	}
	wp := windowPlacement{Length: uint32(unsafe.Sizeof(windowPlacement{}))}
	if ret, _, _ := procGetWindowPlacement.Call(hWnd, uintptr(unsafe.Pointer(&wp))); ret == 0 {
		return
	}
	wp.ShowCmd = swShowNoActivate
	procSetWindowPlacement.Call(hWnd, uintptr(unsafe.Pointer(&wp)))
}

func ownerOf(hWnd uintptr) uintptr {
	owner, _, _ := procGetWindow.Call(hWnd, gwOwner)
	return owner
}

func classOf(hWnd uintptr) string {
	var buf [256]uint16
	n, _, _ := procGetClassNameW.Call(hWnd, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf[:n])
}

func titleOf(hWnd uintptr) string {
	var buf [256]uint16
	procGetWindowTextW.Call(hWnd, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	return syscall.UTF16ToString(buf[:])
}

func isVisible(hWnd uintptr) bool {
	visible, _, _ := procIsWindowVisible.Call(hWnd)
	return visible != 0
}

func GetHWndByTitle(title string) (uintptr, error) {
	var hWnd uintptr
	titleUTF16, errParse := syscall.UTF16PtrFromString(title)
	if errParse != nil {
		return 0, errParse
	}

	for retry := 0; retry < 20; retry++ {
		hWnd, _, _ = procFindWindowW.Call(0, uintptr(unsafe.Pointer(titleUTF16)))
		if hWnd != 0 {
			return hWnd, nil
		}
		time.Sleep(50 * time.Millisecond)
	}
	return 0, fmt.Errorf("window not found")
}

// GetHWndByTitleContains returns the browser frame whose caption contains
// substring. Sweeps every window before choosing — a bubble sitting above the
// frame in Z-order can carry a matching caption, and stopping at the first hit
// would return it.
func GetHWndByTitleContains(substring string) (uintptr, error) {
	var cands []windowCandidate

	enumWindowsProc := syscall.NewCallback(func(h syscall.Handle, lparam uintptr) uintptr {
		hWnd := uintptr(h)
		if !strings.Contains(titleOf(hWnd), substring) {
			return 1
		}
		cands = append(cands, windowCandidate{
			hwnd:       hWnd,
			classMatch: isBrowserFrameClass(classOf(hWnd)),
			owned:      ownerOf(hWnd) != 0,
			titled:     true,
		})
		return 1
	})

	_, _, _ = procEnumWindows.Call(enumWindowsProc, 0)

	if hWnd := pickBrowserWindow(cands); hWnd != 0 {
		return hWnd, nil
	}
	return 0, fmt.Errorf("window not found")
}

// MoveWindow positions and sizes the window. A minimized or maximized window
// is returned to the normal state first — SetWindowPos reports success on both
// while the window keeps its parked or full-screen rect, which is why
// arranging a tray of profiles silently skipped every one the user had
// minimized or maximized.
func MoveWindow(hWnd uintptr, x, y, width, height int) error {
	normalizeState(hWnd)
	_, _, err := procSetWindowPos.Call(
		hWnd,
		HWND_TOP,
		uintptr(x),
		uintptr(y),
		uintptr(width),
		uintptr(height),
		SWP_NOACTIVATE|SWP_SHOWWINDOW,
	)
	if err != nil && err.Error() != "The operation completed successfully." {
		return err
	}
	return nil
}

func HideWindow(hWnd uintptr) error {
	_, _, err := procSetWindowPos.Call(
		hWnd,
		HWND_TOP,
		0,
		0,
		0,
		0,
		SWP_HIDEWINDOW|SWP_NOSIZE|SWP_NOMOVE,
	)
	if err != nil && err.Error() != "The operation completed successfully." {
		return err
	}
	return nil
}

func ShowWindow(hWnd uintptr) error {
	_, _, err := procSetWindowPos.Call(
		hWnd,
		HWND_TOP,
		0,
		0,
		0,
		0,
		SWP_SHOWWINDOW|SWP_NOSIZE|SWP_NOMOVE,
	)
	if err != nil && err.Error() != "The operation completed successfully." {
		return err
	}
	return nil
}

// FocusWindow raises the window. Restores it first when minimized —
// SetForegroundWindow does not un-minimize, so focusing a minimized profile
// used to do nothing visible. SW_RESTORE activates, which is what focus wants.
func FocusWindow(hWnd uintptr) error {
	if isIconic(hWnd) {
		procShowWindow.Call(hWnd, uintptr(swRestore))
	}
	_, _, err := procSetForegroundWindow.Call(hWnd)
	if err != nil && err.Error() != "The operation completed successfully." {
		return err
	}
	return nil
}

// Default retry budget for post-Launch race (window may not exist yet).
const defaultPidRetries = 30

func GetHWndByPID(pid int) (uintptr, error) {
	return getHWndByPIDRetries(pid, defaultPidRetries)
}

func getHWndByPIDRetries(pid, retries int) (uintptr, error) {
	if hWnd, ok := GetHWndByPIDs([]int{pid}, retries)[pid]; ok {
		return hWnd, nil
	}
	return 0, fmt.Errorf("window not found for PID %d", pid)
}

// GetHWndByPIDs sweeps all top-level windows once and buckets visible windows
// by PID. Avoids N separate EnumWindows passes when arranging many profiles.
// Retries the whole sweep up to `retries` times. Missing PIDs are simply absent
// from the result map — callers decide how to handle.
//
// Every window of a PID is collected before one is chosen: Chrome's popup
// bubbles share their parent's PID and class and sit above the frame in
// Z-order, so taking the first hit returns the bubble (see rankBrowserWindow).
// A low-confidence pick is only accepted on the final sweep, so a window that
// is still being created right after launch gets a chance to grow a caption
// first.
func GetHWndByPIDs(pids []int, retries int) map[int]uintptr {
	want := make(map[int]struct{}, len(pids))
	for _, p := range pids {
		want[p] = struct{}{}
	}
	out := make(map[int]uintptr, len(want))

	for retry := 0; retry < retries; retry++ {
		last := retry == retries-1
		cands := make(map[int][]windowCandidate, len(want))

		enumProc := syscall.NewCallback(func(h syscall.Handle, lparam uintptr) uintptr {
			var windowPID uint32
			procGetWindowThreadProcessId.Call(uintptr(h), uintptr(unsafe.Pointer(&windowPID)))
			pid := int(windowPID)
			if _, wanted := want[pid]; !wanted {
				return 1
			}
			if _, found := out[pid]; found {
				return 1
			}
			hWnd := uintptr(h)
			if !isVisible(hWnd) {
				return 1
			}
			cands[pid] = append(cands[pid], windowCandidate{
				hwnd:       hWnd,
				classMatch: isBrowserFrameClass(classOf(hWnd)),
				owned:      ownerOf(hWnd) != 0,
				titled:     titleOf(hWnd) != "",
			})
			return 1
		})
		procEnumWindows.Call(enumProc, 0)

		for pid, list := range cands {
			hWnd, rank := rankBrowserWindow(list)
			if hWnd == 0 {
				continue
			}
			if rank > confidentRank && !last {
				continue
			}
			out[pid] = hWnd
		}
		if len(out) == len(want) {
			return out
		}
		if !last {
			time.Sleep(200 * time.Millisecond)
		}
	}
	return out
}
