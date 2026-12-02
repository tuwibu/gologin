// Package screen computes window-tiling layouts over the machine's monitors.
package screen

import (
	"errors"
	"math"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Rect is a rectangle in physical pixels (the coordinates browser windows use).
type Rect struct {
	X, Y, Width, Height int
}

// ErrNoMonitor is returned when no monitor can be resolved.
var ErrNoMonitor = errors.New("monitor not found")

// WorkArea returns the usable area (taskbar excluded) of a monitor: 0 is the
// primary one, n >= 1 the n-th monitor in the OS order.
func WorkArea(monitor int) (Rect, error) {
	app := application.Get()
	if app == nil {
		return Rect{}, ErrNoMonitor
	}
	return workAreaOf(app.Screen.GetAll(), monitor)
}

func workAreaOf(screens []*application.Screen, monitor int) (Rect, error) {
	var pick *application.Screen
	if monitor <= 0 {
		for _, s := range screens {
			if s != nil && s.IsPrimary {
				pick = s
				break
			}
		}
	} else if monitor <= len(screens) {
		pick = screens[monitor-1]
	}
	if pick == nil {
		return Rect{}, ErrNoMonitor
	}
	a := pick.PhysicalWorkArea
	if a.Width <= 0 || a.Height <= 0 {
		a = pick.PhysicalBounds
	}
	if a.Width <= 0 || a.Height <= 0 {
		return Rect{}, ErrNoMonitor
	}
	return Rect{X: a.X, Y: a.Y, Width: a.Width, Height: a.Height}, nil
}

// Grid splits area into n cells separated by gap pixels. cols/rows of 0 mean
// "auto": with both 0, fewer than 4 windows share one row and more use a
// square-ish grid; with one set the other is derived. If cols*rows is too
// small for n, rows grow so every window still gets a cell. The last
// column/row absorbs rounding so the area is fully covered.
func Grid(area Rect, n, cols, rows, gap int) []Rect {
	if n <= 0 || area.Width <= 0 || area.Height <= 0 {
		return nil
	}
	if gap < 0 {
		gap = 0
	}
	switch {
	case cols <= 0 && rows <= 0:
		if n < 4 {
			cols, rows = n, 1
		} else {
			cols = int(math.Ceil(math.Sqrt(float64(n))))
			rows = (n + cols - 1) / cols
		}
	case cols <= 0:
		cols = (n + rows - 1) / rows
	case rows <= 0 || cols*rows < n:
		rows = (n + cols - 1) / cols
	}
	// Keep every cell at least 1px wide/high whatever gap was asked for.
	if maxGap := (area.Width - cols) / max(cols-1, 1); gap > maxGap {
		gap = max(maxGap, 0)
	}
	if maxGap := (area.Height - rows) / max(rows-1, 1); gap > maxGap {
		gap = max(maxGap, 0)
	}
	cellW := area.Width - gap*(cols-1)
	cellH := area.Height - gap*(rows-1)
	out := make([]Rect, 0, n)
	for i := 0; i < n; i++ {
		c, r := i%cols, i/cols
		x0, x1 := c*cellW/cols, (c+1)*cellW/cols
		y0, y1 := r*cellH/rows, (r+1)*cellH/rows
		out = append(out, Rect{
			X:      area.X + x0 + c*gap,
			Y:      area.Y + y0 + r*gap,
			Width:  x1 - x0,
			Height: y1 - y0,
		})
	}
	return out
}
