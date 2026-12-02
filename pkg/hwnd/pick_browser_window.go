package hwnd

// windowCandidate is one visible top-level window belonging to the PID (or
// title) being searched, plus the signals used to tell a real browser frame
// apart from a popup bubble.
type windowCandidate struct {
	hwnd       uintptr
	classMatch bool
	owned      bool
	titled     bool
}

// browserFrameClasses are the top-level window classes used by the browsers
// this app launches. Only a tie-break: Chrome shares its class between the
// browser frame and its bubbles, and mimic builds may report something else
// entirely, so a class miss must never disqualify a candidate.
var browserFrameClasses = []string{
	"Chrome_WidgetWin_1", // Chrome / Chromium-based
	"MozillaWindowClass", // Firefox
}

func isBrowserFrameClass(name string) bool {
	for _, c := range browserFrameClasses {
		if name == c {
			return true
		}
	}
	return false
}

// confidentRank is the worst rank that still identifies a real browser frame
// (unowned + captioned). Ranks above it are last-resort guesses.
const confidentRank = 2

// rankBrowserWindow picks the browser frame among the candidates and reports
// how confident that pick is (1 = best, 0 = nothing to pick).
//
// Chrome shares the class `Chrome_WidgetWin_1` between the browser frame and
// its bubbles (Save password, Restore pages, permission prompts, menus).
// EnumWindows walks in Z-order, so a bubble that is currently on top is met
// BEFORE the frame — taking the first match moves the bubble around instead of
// the window, which is exactly the arrange bug this replaces.
//
// Two signals separate them:
//   - owner: a bubble is owned by the frame (GetWindow GW_OWNER != 0); a real
//     top-level frame has no owner. Language- and browser-independent, so it
//     leads.
//   - caption: the frame has one ("<page> - Google Chrome"); a bubble usually
//     does not.
//
// Pure so it can be tested off Windows — the syscalls live in the callers.
func rankBrowserWindow(cands []windowCandidate) (uintptr, int) {
	tiers := []func(windowCandidate) bool{
		func(c windowCandidate) bool { return !c.owned && c.titled && c.classMatch },
		func(c windowCandidate) bool { return !c.owned && c.titled },
		func(c windowCandidate) bool { return !c.owned },
		func(c windowCandidate) bool { return c.titled },
		func(windowCandidate) bool { return true },
	}
	for i, ok := range tiers {
		for _, c := range cands {
			if ok(c) {
				return c.hwnd, i + 1
			}
		}
	}
	return 0, 0
}

func pickBrowserWindow(cands []windowCandidate) uintptr {
	h, _ := rankBrowserWindow(cands)
	return h
}
