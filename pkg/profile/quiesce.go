package profile

import (
	"log"
	"os"
	"path/filepath"
	"time"
)

const quiescePollInterval = 200 * time.Millisecond

// quiesceProbePaths are profile-relative files that the parent chrome.exe
// releases AFTER renderer/network/cache subprocesses exit. LOCK alone is
// insufficient on Windows: the parent drops LOCK before the network service
// flushes Cache_Data handles, so sanitize/zip can race against the cache
// subprocess and trip ERROR_SHARING_VIOLATION on data_0.
//
// Network/Cookies is probed because the network service flushes the cookie
// SQLite store after the cache subprocess exits; if we sanitize/zip before
// it finishes, the snapshot can capture a stale or partially-written DB.
var quiesceProbePaths = []string{
	filepath.Join("Default", "LOCK"),
	filepath.Join("Default", "Cache", "Cache_Data", "data_0"),
	filepath.Join("Default", "Code Cache", "js", "index"),
	filepath.Join("Default", "Network", "Cookies"),
}

// waitForChromeQuiesce blocks until every probe file in the profile is either
// missing or openable for read+write (i.e. no other process holds an exclusive
// handle), or the timeout elapses.
//
// Returns true on full quiesce, false on timeout. Caller decides whether a
// timeout is fatal — sanitize/upload should treat false as "files may still be
// locked, expect transient errors".
func waitForChromeQuiesce(profileDir string, timeout time.Duration) bool {
	start := time.Now()
	deadline := start.Add(timeout)

	for {
		if allProbesFree(profileDir) {
			log.Printf("[quiesce] %s ready in %v", profileDir, time.Since(start).Round(time.Millisecond))
			return true
		}
		if time.Now().After(deadline) {
			log.Printf("[quiesce] %s timeout after %v — sanitize/zip may hit locked files", profileDir, timeout)
			return false
		}
		time.Sleep(quiescePollInterval)
	}
}

func allProbesFree(profileDir string) bool {
	for _, rel := range quiesceProbePaths {
		full := filepath.Join(profileDir, rel)
		f, err := os.OpenFile(full, os.O_RDWR, 0)
		if err == nil {
			f.Close()
			continue
		}
		if os.IsNotExist(err) {
			continue
		}
		return false
	}
	return true
}
