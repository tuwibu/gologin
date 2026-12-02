package chrome

import (
	"fmt"
	"strings"
)

func BuildArgs(args ChromeArgs) []string {
	var flags []string

	if args.UserDataDir != "" {
		flags = append(flags, fmt.Sprintf("--user-data-dir=%s", args.UserDataDir))
	}
	if args.UserAgent != "" {
		flags = append(flags, fmt.Sprintf("--user-agent=%s", args.UserAgent))
	}
	if args.ProxyServer != "" {
		flags = append(flags, fmt.Sprintf("--proxy-server=%s", args.ProxyServer))
	}
	if len(args.Extensions) > 0 {
		flags = append(flags, fmt.Sprintf("--load-extension=%s", strings.Join(args.Extensions, ",")))
	}

	flags = append(flags,
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-background-networking",
		"--disable-sync",
		"--disable-translate",
		"--metrics-recording-only",
		"--no-service-autorun",
	)

	for key, value := range args.ExtraArgs {
		if value != "" {
			flags = append(flags, fmt.Sprintf("--%s=%s", key, value))
		} else {
			flags = append(flags, fmt.Sprintf("--%s", key))
		}
	}

	// Extra appended last — Chrome resolves duplicates by last occurrence.
	flags = append(flags, args.Extra...)

	return flags
}
