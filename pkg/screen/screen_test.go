package screen

import "testing"

// Every running window gets its own cell inside the work area, none overlap,
// and with no gap the area is fully covered.
func TestGrid_TwentyWindowsTileTheAreaWithoutOverlap(t *testing.T) {
	area := Rect{X: 100, Y: 50, Width: 1920, Height: 1040}
	cells := Grid(area, 20, 0, 0, 0)
	if len(cells) != 20 {
		t.Fatalf("got %d cells, want 20", len(cells))
	}
	for i, a := range cells {
		if a.Width <= 0 || a.Height <= 0 || a.X < area.X || a.Y < area.Y ||
			a.X+a.Width > area.X+area.Width || a.Y+a.Height > area.Y+area.Height {
			t.Fatalf("cell %d %+v outside area", i, a)
		}
		for j := i + 1; j < len(cells); j++ {
			b := cells[j]
			if a.X < b.X+b.Width && b.X < a.X+a.Width && a.Y < b.Y+b.Height && b.Y < a.Y+a.Height {
				t.Fatalf("cells %d and %d overlap: %+v %+v", i, j, a, b)
			}
		}
	}
	// 5 columns x 4 rows: the last cell reaches the bottom-right corner exactly.
	last := cells[19]
	if last.X+last.Width != area.X+area.Width || last.Y+last.Height != area.Y+area.Height {
		t.Fatalf("last cell %+v does not reach the area corner", last)
	}
}

func TestGrid_GapSeparatesWindows(t *testing.T) {
	cells := Grid(Rect{Width: 1000, Height: 500}, 2, 2, 1, 10)
	if got := cells[1].X - (cells[0].X + cells[0].Width); got != 10 {
		t.Fatalf("gap between columns = %d, want 10", got)
	}
	if cells[1].X+cells[1].Width != 1000 {
		t.Fatalf("right edge = %d, want 1000", cells[1].X+cells[1].Width)
	}
}

func TestGrid_TooSmallGridGrowsRowsSoNoWindowIsDropped(t *testing.T) {
	if got := len(Grid(Rect{Width: 800, Height: 600}, 7, 2, 2, 0)); got != 7 {
		t.Fatalf("got %d cells, want 7", got)
	}
}

func TestGrid_HugeGapStillLeavesUsableCells(t *testing.T) {
	for _, c := range Grid(Rect{Width: 300, Height: 300}, 9, 3, 3, 10000) {
		if c.Width < 1 || c.Height < 1 {
			t.Fatalf("degenerate cell %+v", c)
		}
	}
}
