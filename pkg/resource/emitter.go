package resource

import (
	"context"

	"gologin/pkg/emit"
)

// Event names emitted to the frontend during a browser download.
const (
	EventStart    = "resource:start"
	EventProgress = "resource:progress"
	EventError    = "resource:error"
	EventFinish   = "resource:finish"
)

// ResourceEmitter sends Wails events for resource download lifecycle.
type ResourceEmitter struct {
	ctx   context.Context
	key   string // unique key per item (e.g. "orbita_browser-120.0.0")
	title string // human-readable label
}

// ResourceEvent is the payload emitted on every event.
type ResourceEvent struct {
	Key         string  `json:"key"`
	Title       string  `json:"title"`
	Description string  `json:"description"`
	Progress    float64 `json:"progress"`
}

// NewResourceEmitter creates a new emitter for a specific binary item.
func NewResourceEmitter(ctx context.Context, key, title string) *ResourceEmitter {
	return &ResourceEmitter{ctx: ctx, key: key, title: title}
}

func (e *ResourceEmitter) Start() {
	emit.Event(EventStart, ResourceEvent{Key: e.key, Title: e.title})
}

func (e *ResourceEmitter) Progress(description string, progress float64) {
	emit.Event(EventProgress, ResourceEvent{
		Key: e.key, Title: e.title, Description: description, Progress: progress,
	})
}

func (e *ResourceEmitter) Finish() {
	emit.Event(EventFinish, ResourceEvent{
		Key: e.key, Title: e.title, Progress: 100,
	})
}

func (e *ResourceEmitter) Error(message string) {
	emit.Event(EventError, ResourceEvent{
		Key: e.key, Title: e.title, Description: message, Progress: 100,
	})
}
