package main

import (
	"context"
	"errors"
	"os/exec"
	"regexp"
	"strconv"
)

const (
	settingLanguage          = "ui.language"
	settingTheme             = "ui.theme"
	settingRAMGatePercent    = "ui.ram_gate_percent"
	settingMaxBulkConcurrent = "ui.max_bulk_concurrency"
)

var languagePattern = regexp.MustCompile(`^[a-z]{2}(-[A-Z]{2})?$`)

// Settings is the user-tunable configuration. RAMGatePercent applies from the next app start.
type Settings struct {
	Language           string `json:"language"`
	Theme              string `json:"theme"` // light | dark | system
	RAMGatePercent     int    `json:"ramGatePercent"`
	MaxBulkConcurrency int    `json:"maxBulkConcurrency"`
}

func defaultSettings() Settings {
	return Settings{Language: "vi", Theme: "dark", RAMGatePercent: 90, MaxBulkConcurrency: 3}
}

// loadSettings reads stored values over the defaults; unreadable or invalid values keep the default.
func (a *App) loadSettings(ctx context.Context) Settings {
	s := defaultSettings()
	str := func(key string, dst *string) {
		if v, ok, err := a.store.GetSetting(ctx, key); err == nil && ok && v != "" {
			*dst = v
		}
	}
	num := func(key string, dst *int) {
		if v, ok, err := a.store.GetSetting(ctx, key); err == nil && ok {
			if n, err := strconv.Atoi(v); err == nil {
				*dst = n
			}
		}
	}
	str(settingLanguage, &s.Language)
	str(settingTheme, &s.Theme)
	num(settingRAMGatePercent, &s.RAMGatePercent)
	num(settingMaxBulkConcurrent, &s.MaxBulkConcurrency)
	if validateSettings(s) != nil {
		return defaultSettings()
	}
	return s
}

func validateSettings(s Settings) error {
	switch {
	case !languagePattern.MatchString(s.Language):
		return errors.New("Invalid language.")
	case s.Theme != "light" && s.Theme != "dark" && s.Theme != "system":
		return errors.New("Theme must be light, dark or system.")
	case s.RAMGatePercent < 50 || s.RAMGatePercent > 99:
		return errors.New("RAM limit must be between 50 and 99 percent.")
	case s.MaxBulkConcurrency < 1 || s.MaxBulkConcurrency > 10:
		return errors.New("Concurrent launches must be between 1 and 10.")
	}
	return nil
}

// GetSettings returns the stored settings merged over the defaults.
func (a *App) GetSettings() Settings {
	return a.loadSettings(a.ctx)
}

// SaveSettings validates and stores all settings.
func (a *App) SaveSettings(s Settings) error {
	if err := validateSettings(s); err != nil {
		return err
	}
	for k, v := range map[string]string{
		settingLanguage:          s.Language,
		settingTheme:             s.Theme,
		settingRAMGatePercent:    strconv.Itoa(s.RAMGatePercent),
		settingMaxBulkConcurrent: strconv.Itoa(s.MaxBulkConcurrency),
	} {
		if err := a.store.SetSetting(a.ctx, k, v); err != nil {
			return friendlyError(err)
		}
	}
	return nil
}

// OpenDataFolder shows the data root in Explorer.
func (a *App) OpenDataFolder() error {
	cmd := exec.Command("explorer", a.paths.Root)
	if err := cmd.Start(); err != nil {
		return errors.New("Could not open the data folder.")
	}
	go func() { _ = cmd.Wait() }() // explorer exits non-zero even on success; just reap it
	return nil
}
