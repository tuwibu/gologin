package emit

import "github.com/wailsapp/wails/v3/pkg/application"

// Event broadcasts a named event to the frontend. The frontend receives one
// payload: nothing, the single value, or an array when several are passed.
// No-op before the Wails application exists (unit tests, early boot).
func Event(name string, data ...any) {
	if app := application.Get(); app != nil {
		app.Event.Emit(name, data...)
	}
}
