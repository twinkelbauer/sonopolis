package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Tiny hardware watchdog: samples memory, CPU load and goroutines, logs a loud
// "TELEMETRY WARN" line when something looks like it is about to fall over, and
// serves the latest sample on GET /health (503 while warning, for uptime checks).

const (
	telemetryEvery   = 15 * time.Second
	telemetrySummary = 10 * time.Minute
	memWarnPct       = 85.0  // % of the container limit (or host RAM if unlimited)
	loadWarnPerCPU   = 2.0   // 1-min load average per usable CPU
	goroutineWarn    = 20000 // a leak, not normal WebSocket traffic
)

type Health struct {
	Status      string    `json:"status"` // "ok" or "warn"
	Warnings    []string  `json:"warnings"`
	SampledAt   time.Time `json:"sampledAt"`
	UptimeSec   int64     `json:"uptimeSec"`
	MemUsedMB   float64   `json:"memUsedMB"`
	MemLimitMB  float64   `json:"memLimitMB"` // 0 = unknown (e.g. macOS dev)
	MemUsedPct  float64   `json:"memUsedPct"`
	MemSource   string    `json:"memSource"` // cgroup, host, go-runtime
	GoHeapMB    float64   `json:"goHeapMB"`
	Load1       float64   `json:"load1"`
	CPUs        int       `json:"cpus"`
	Goroutines  int       `json:"goroutines"`
	WSClients   int       `json:"wsClients"`
	PointsTotal int       `json:"pointsTotal"`
}

type Telemetry struct {
	mu    sync.RWMutex
	last  Health
	start time.Time
	store *Store
	hub   *Hub
}

func NewTelemetry(s *Store, h *Hub) *Telemetry {
	t := &Telemetry{start: time.Now(), store: s, hub: h}
	t.last = t.sample()
	return t
}

func (t *Telemetry) Last() Health {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.last
}

func (t *Telemetry) Run(ctx context.Context) {
	tick := time.NewTicker(telemetryEvery)
	defer tick.Stop()
	lastSummary := time.Now()
	wasWarn := false
	t.logLine("start", t.Last())
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		h := t.sample()
		t.mu.Lock()
		t.last = h
		t.mu.Unlock()

		switch {
		case h.Status == "warn":
			t.logLine("WARN "+strings.Join(h.Warnings, "; "), h)
		case wasWarn:
			t.logLine("recovered", h)
		case time.Since(lastSummary) >= telemetrySummary:
			t.logLine("ok", h)
			lastSummary = time.Now()
		}
		wasWarn = h.Status == "warn"
	}
}

func (t *Telemetry) logLine(msg string, h Health) {
	log.Printf("TELEMETRY %s | mem %.0f/%.0fMB (%.0f%%, %s) heap %.0fMB load %.2f/%dcpu goroutines %d ws %d points %d",
		msg, h.MemUsedMB, h.MemLimitMB, h.MemUsedPct, h.MemSource, h.GoHeapMB, h.Load1, h.CPUs, h.Goroutines, h.WSClients, h.PointsTotal)
}

func (t *Telemetry) sample() Health {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	h := Health{
		Status:     "ok",
		Warnings:   []string{},
		SampledAt:  time.Now().UTC(),
		UptimeSec:  int64(time.Since(t.start).Seconds()),
		GoHeapMB:   mb(ms.HeapAlloc),
		CPUs:       runtime.GOMAXPROCS(0), // respects container CPU limits
		Goroutines: runtime.NumGoroutine(),
	}
	if t.hub != nil {
		t.hub.mu.RLock()
		h.WSClients = len(t.hub.clients)
		t.hub.mu.RUnlock()
	}
	if t.store != nil {
		h.PointsTotal = t.store.Count()
	}

	used, limit, src := memUsage()
	if src == "" {
		used, src = ms.Sys, "go-runtime"
	}
	h.MemUsedMB, h.MemLimitMB, h.MemSource = mb(used), mb(limit), src
	if limit > 0 {
		h.MemUsedPct = 100 * float64(used) / float64(limit)
	}
	h.Load1 = load1()

	if h.MemUsedPct >= memWarnPct {
		h.Warnings = append(h.Warnings, fmt.Sprintf("memory at %.0f%% of %s limit (OOM kill risk)", h.MemUsedPct, src))
	}
	if h.Load1 >= loadWarnPerCPU*float64(h.CPUs) {
		h.Warnings = append(h.Warnings, fmt.Sprintf("load %.2f on %d cpus", h.Load1, h.CPUs))
	}
	if h.Goroutines >= goroutineWarn {
		h.Warnings = append(h.Warnings, fmt.Sprintf("%d goroutines (leak?)", h.Goroutines))
	}
	if len(h.Warnings) > 0 {
		h.Status = "warn"
	}
	return h
}

// memUsage prefers the cgroup v2 limit (what actually OOM-kills the container),
// falling back to host RAM from /proc/meminfo. Returns src "" when neither exists.
func memUsage() (used, limit uint64, src string) {
	cur, err1 := readUint("/sys/fs/cgroup/memory.current")
	max, err2 := readUint("/sys/fs/cgroup/memory.max") // "max" = unlimited -> error
	if err1 == nil && err2 == nil && max > 0 {
		return cur, max, "cgroup"
	}
	b, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return 0, 0, ""
	}
	var total, avail uint64
	for _, line := range strings.Split(string(b), "\n") {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		n, _ := strconv.ParseUint(f[1], 10, 64)
		switch f[0] {
		case "MemTotal:":
			total = n * 1024
		case "MemAvailable:":
			avail = n * 1024
		}
	}
	if total == 0 {
		return 0, 0, ""
	}
	return total - avail, total, "host"
}

func load1() float64 {
	b, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return 0
	}
	f := strings.Fields(string(b))
	if len(f) == 0 {
		return 0
	}
	v, _ := strconv.ParseFloat(f[0], 64)
	return v
}

func readUint(path string) (uint64, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return 0, err
	}
	return strconv.ParseUint(strings.TrimSpace(string(b)), 10, 64)
}

func mb(b uint64) float64 { return float64(b) / (1 << 20) }
