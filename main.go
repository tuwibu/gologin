package main

import (
	"embed"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed all:frontend/dist
var assets embed.FS

// Version is stamped at build time via -ldflags "-X main.Version=1.2.3".
var Version = "0.1.0"

const webview2URL = "https://developer.microsoft.com/microsoft-edge/webview2/"

// webview2RuntimeGUID is the Evergreen runtime's EdgeUpdate client id.
const webview2RuntimeGUID = `{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`

// webview2Installed reports whether the Evergreen WebView2 runtime is present
// (machine-wide 32/64-bit view or per-user), without installing anything.
func webview2Installed() bool {
	keys := []struct {
		root registry.Key
		path string
	}{
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\` + webview2RuntimeGUID},
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\EdgeUpdate\Clients\` + webview2RuntimeGUID},
		{registry.CURRENT_USER, `Software\Microsoft\EdgeUpdate\Clients\` + webview2RuntimeGUID},
	}
	for _, k := range keys {
		key, err := registry.OpenKey(k.root, k.path, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		pv, _, err := key.GetStringValue("pv")
		key.Close()
		if err == nil && pv != "" && pv != "0.0.0.0" {
			return true
		}
	}
	return false
}

// requireWebView2 shows a native message box with the download link and
// reports false when the runtime is missing; the caller exits. No auto-install.
func requireWebView2() bool {
	if webview2Installed() {
		return true
	}
	text, _ := windows.UTF16PtrFromString("GoLogin cần Microsoft Edge WebView2 Runtime nhưng máy chưa có.\n\nTải và cài tại:\n" + webview2URL + "\n\nSau khi cài xong, mở lại GoLogin.")
	title, _ := windows.UTF16PtrFromString("GoLogin - thiếu WebView2")
	_, _ = windows.MessageBox(0, text, title, windows.MB_OK|windows.MB_ICONERROR)
	return false
}

func main() {
	if !requireWebView2() {
		os.Exit(1)
	}

	app := NewApp(Version)

	wailsApp := application.New(application.Options{
		Name:     "GoLogin",
		Services: []application.Service{application.NewService(app)},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
	})

	window := wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:     "GoLogin",
		Width:     1600,
		MinWidth:  1600,
		Height:    940,
		MinHeight: 940,
		Frameless: true,
		URL:       "/",
	})
	// Closing via the window X must also run shutdown; hooks run off the main thread.
	window.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) {
		_ = app.ServiceShutdown()
	})

	if err := wailsApp.Run(); err != nil {
		println("Error:", err.Error())
	}
}
