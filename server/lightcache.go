package main

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"sync"
)

// Disk cache for traffic-light geometry, so a restart serves lights immediately instead of waiting for
// the ~20k-Thing upstream load. Only positions/metadata matter; values restart as unknown and MQTT fills them in.
// Enabled by CACHE_DIR (set to /data in the Docker image, backed by a volume). Unset = no cache.

const lightCacheVersion = 1

type lightCacheFile struct {
	Version int     `json:"version"`
	Points  []Point `json:"points"`
}

var (
	cacheDir     = os.Getenv("CACHE_DIR")
	restoreOnce  sync.Once
	lightCacheMu sync.Mutex
)

func lightCachePath() string { return filepath.Join(cacheDir, "traffic-lights.json") }

// restoreLights loads cached lights into the store. Returns how many were restored.
func restoreLights(s *Store) int {
	if cacheDir == "" {
		return 0
	}
	data, err := os.ReadFile(lightCachePath())
	if errors.Is(err, os.ErrNotExist) {
		log.Printf("[lights] no cache at %s yet", lightCachePath())
		return 0
	}
	if err != nil {
		log.Printf("[lights] read cache: %v", err)
		return 0
	}
	var f lightCacheFile
	if err := json.Unmarshal(data, &f); err != nil || f.Version != lightCacheVersion {
		log.Printf("[lights] ignoring unusable cache %s (version %d, err %v)", lightCachePath(), f.Version, err)
		return 0
	}
	for _, p := range f.Points {
		p.Value = stateUnknown
		if seen, ok := lastSeen.LoadAndDelete(p.ID); ok {
			p.Value, p.UpdatedAt = seen.(Point).Value, seen.(Point).UpdatedAt
		}
		s.Upsert(p)
	}
	return len(f.Points)
}

// saveLights writes all traffic lights to the cache atomically (tmp file + rename).
func saveLights(s *Store) {
	if cacheDir == "" {
		return
	}
	lightCacheMu.Lock()
	defer lightCacheMu.Unlock()
	data, err := json.Marshal(lightCacheFile{Version: lightCacheVersion, Points: s.List(labelTrafficLight, nil, 0)})
	if err != nil {
		log.Printf("[lights] encode cache: %v", err)
		return
	}
	tmp := lightCachePath() + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[lights] write cache: %v", err)
		return
	}
	if err := os.Rename(tmp, lightCachePath()); err != nil {
		log.Printf("[lights] write cache: %v", err)
	}
}
