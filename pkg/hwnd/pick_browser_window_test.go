package hwnd

import "testing"

// The real bug: a "Save password" bubble shares the class and PID of the
// browser frame and sits ahead of it in Z-order. Stopping at the first match
// arranged the bubble instead of the window.
func TestPickBrowserWindow_SkipsOwnedBubbleAheadInZOrder(t *testing.T) {
	got := pickBrowserWindow([]windowCandidate{
		{hwnd: 111, classMatch: true, owned: true, titled: false},
		{hwnd: 222, classMatch: true, owned: false, titled: true},
	})
	if got != 222 {
		t.Errorf("want browser frame 222, got %d", got)
	}
}

// Some bubbles do carry a caption. Ownership decides, not the title.
func TestPickBrowserWindow_OwnerBeatsTitle(t *testing.T) {
	got := pickBrowserWindow([]windowCandidate{
		{hwnd: 111, classMatch: true, owned: true, titled: true},
		{hwnd: 222, classMatch: true, owned: false, titled: false},
	})
	if got != 222 {
		t.Errorf("owned candidate must lose, got %d", got)
	}
}

// Firefox and mimic report other class names — a class miss must not
// disqualify an otherwise-real frame.
func TestPickBrowserWindow_UnknownClassStillWins(t *testing.T) {
	got := pickBrowserWindow([]windowCandidate{
		{hwnd: 111, classMatch: true, owned: true, titled: true},
		{hwnd: 222, classMatch: false, owned: false, titled: true},
	})
	if got != 222 {
		t.Errorf("want unowned+titled frame 222, got %d", got)
	}
}

// Two real frames of the same profile: take the first, but never a bubble
// standing in front of them.
func TestPickBrowserWindow_MultipleRealWindowsPicksFirstReal(t *testing.T) {
	got := pickBrowserWindow([]windowCandidate{
		{hwnd: 111, classMatch: true, owned: true, titled: false},
		{hwnd: 222, classMatch: true, owned: false, titled: true},
		{hwnd: 333, classMatch: true, owned: false, titled: true},
	})
	if got != 222 {
		t.Errorf("want first real frame 222, got %d", got)
	}
}

// Last resort: an owned window is still better than reporting "not found" when
// it is all the PID has. Rank says the pick is a guess.
func TestRankBrowserWindow_LastResortIsLowConfidence(t *testing.T) {
	got, rank := rankBrowserWindow([]windowCandidate{
		{hwnd: 111, classMatch: false, owned: true, titled: false},
	})
	if got != 111 {
		t.Errorf("want 111, got %d", got)
	}
	if rank <= confidentRank {
		t.Errorf("rank %d must exceed confidentRank %d", rank, confidentRank)
	}
}

// A real frame is a confident pick, so the PID sweep accepts it immediately
// instead of burning its retries.
func TestRankBrowserWindow_RealFrameIsConfident(t *testing.T) {
	_, rank := rankBrowserWindow([]windowCandidate{
		{hwnd: 222, classMatch: true, owned: false, titled: true},
	})
	if rank > confidentRank {
		t.Errorf("real frame rank %d must be within confidentRank %d", rank, confidentRank)
	}
}

func TestRankBrowserWindow_EmptyReturnsZero(t *testing.T) {
	got, rank := rankBrowserWindow(nil)
	if got != 0 || rank != 0 {
		t.Errorf("want (0,0), got (%d,%d)", got, rank)
	}
}
