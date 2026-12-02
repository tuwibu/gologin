package profile

import (
	"errors"
	"fmt"
	"log"
	"sort"

	"gologin/pkg/hwnd"
	"gologin/pkg/screen"
)

// arrangePIDLookupRetries: arrange is user-triggered after launch, so windows
// already exist or never will; a few sweeps cover a race without stalling.
const arrangePIDLookupRetries = 3

// ErrNothingToArrange is returned when no running profile has a window yet.
var ErrNothingToArrange = errors.New("no running profile to arrange")

// ArrangeOptions describes the grid running windows are tiled into.
type ArrangeOptions struct {
	Cols int `json:"cols"` // 0 = auto
	Rows int `json:"rows"` // 0 = auto
	// Monitor: 0 = primary, n >= 1 = n-th monitor in OS order.
	Monitor int `json:"monitor"`
	Gap     int `json:"gap"` // pixels between windows
}

// ArrangeRunning tiles every running profile's window over the chosen
// monitor, oldest launch first. Windows that cannot be found or moved are
// logged and skipped.
func (m *Manager) ArrangeRunning(opts ArrangeOptions) error {
	var live []RunningInfo
	for _, info := range m.GetRunning() {
		if info.Status == StatusRunning && info.PID != 0 {
			live = append(live, info)
		}
	}
	if len(live) == 0 {
		return ErrNothingToArrange
	}
	sort.Slice(live, func(i, j int) bool {
		if live[i].StartedAt != live[j].StartedAt {
			return live[i].StartedAt < live[j].StartedAt
		}
		return live[i].ID < live[j].ID
	})

	area, err := screen.WorkArea(opts.Monitor)
	if err != nil {
		return fmt.Errorf("arrange: %w", err)
	}
	cells := screen.Grid(area, len(live), opts.Cols, opts.Rows, opts.Gap)

	pids := make([]int, len(live))
	for i, info := range live {
		pids[i] = info.PID
	}
	hwndByPID := hwnd.GetHWndByPIDs(pids, arrangePIDLookupRetries)
	for i, info := range live {
		h, ok := hwndByPID[info.PID]
		if !ok {
			log.Printf("[arrange] profile %d pid=%d: window not found", info.ID, info.PID)
			continue
		}
		c := cells[i]
		if err := hwnd.MoveWindow(h, c.X, c.Y, c.Width, c.Height); err != nil {
			log.Printf("[arrange] profile %d MoveWindow: %v", info.ID, err)
		}
	}
	return nil
}
