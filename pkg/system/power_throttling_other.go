//go:build !windows

package system

// No-op stubs — EcoQoS/priority throttling is Windows-only. Mirrors the
// chrome/registry_other.go pattern so cross-platform builds keep compiling.

func ApplySelf() {}

func ApplyToProcess(pid int) error { return nil }
