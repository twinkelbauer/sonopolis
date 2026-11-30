package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

var httpClient = &http.Client{Timeout: 90 * time.Second}

// userAgent identifies us to the Hamburg open data operators so they can reach us instead of blocking us.
const userAgent = "Sonopolis/1.0 (+https://github.com/twinkelbauer/streetlight-symphony; contact: dev@virose.org)"

const (
	pagePause   = 200 * time.Millisecond // between nextLink pages, to not hammer upstream
	maxAttempts = 4
	maxBackoff  = time.Minute
)

// sleepCtx waits d or until ctx is done.
func sleepCtx(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// retryAfter parses a Retry-After header in seconds, falling back to def.
func retryAfter(h string, def time.Duration) time.Duration {
	if s, err := strconv.Atoi(h); err == nil && s > 0 {
		return min(time.Duration(s)*time.Second, maxBackoff)
	}
	if t, err := http.ParseTime(h); err == nil {
		if d := time.Until(t); d > 0 {
			return min(d, maxBackoff)
		}
	}
	return def
}

// get fetches one URL, retrying network errors, 429 and 5xx with exponential backoff (honouring Retry-After).
func get(ctx context.Context, u string) ([]byte, error) {
	backoff := 2 * time.Second
	for attempt := 1; ; attempt++ {
		body, wait, err := getOnce(ctx, u, backoff)
		if err == nil {
			return body, nil
		}
		if wait == 0 || attempt >= maxAttempts || ctx.Err() != nil {
			return nil, err
		}
		log.Printf("[http] %v; retrying in %s (attempt %d/%d)", err, wait, attempt, maxAttempts)
		if err := sleepCtx(ctx, wait); err != nil {
			return nil, err
		}
		backoff = min(backoff*2, maxBackoff)
	}
}

// getOnce does a single GET. On failure, wait > 0 means the error is worth retrying after that delay.
func getOnce(ctx context.Context, u string, backoff time.Duration) (body []byte, wait time.Duration, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", userAgent)
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, backoff, fmt.Errorf("GET %s: %w", u, err)
	}
	defer res.Body.Close()
	body, err = io.ReadAll(res.Body)
	if err != nil {
		return nil, backoff, fmt.Errorf("read %s: %w", u, err)
	}
	switch {
	case res.StatusCode == http.StatusOK:
		return body, 0, nil
	case res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500:
		return nil, retryAfter(res.Header.Get("Retry-After"), backoff), fmt.Errorf("GET %s: %s: %s", u, res.Status, snippet(body))
	default: // other 4xx: retrying won't help
		return nil, 0, fmt.Errorf("GET %s: %s: %s", u, res.Status, snippet(body))
	}
}

// fetchAll GETs a SensorThings collection and follows @iot.nextLink, calling onPage for each page's raw values.
func fetchAll(ctx context.Context, base, path string, q url.Values, onPage func(json.RawMessage) error) error {
	next := base + path + "?" + q.Encode()
	for first := true; next != ""; first = false {
		if !first {
			if err := sleepCtx(ctx, pagePause); err != nil {
				return err
			}
		}
		body, err := get(ctx, next)
		if err != nil {
			return err
		}
		var page struct {
			Value    json.RawMessage `json:"value"`
			NextLink string          `json:"@iot.nextLink"`
		}
		if err := json.Unmarshal(body, &page); err != nil {
			return fmt.Errorf("decode %s: %w: %s", next, err, snippet(body))
		}
		if err := onPage(page.Value); err != nil {
			return fmt.Errorf("page %s: %w", next, err)
		}
		next = page.NextLink
	}
	return nil
}

// snippet shortens a response body for log output.
func snippet(b []byte) string {
	const max = 300
	if len(b) > max {
		return string(b[:max]) + "…"
	}
	return string(b)
}

// Location is a SensorThings location (GeoJSON Feature or bare geometry).
type Location struct {
	Location struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
		Geometry    *struct {
			Type        string          `json:"type"`
			Coordinates json.RawMessage `json:"coordinates"`
		} `json:"geometry"`
	} `json:"location"`
}

// centroid reduces any GeoJSON geometry (Point, LineString, MultiLineString, ...) to the mean of its vertices.
func (l Location) centroid() (lon, lat float64, ok bool) {
	coords := l.Location.Coordinates
	if l.Location.Geometry != nil {
		coords = l.Location.Geometry.Coordinates
	}
	var sumLon, sumLat float64
	var n int
	var walk func(json.RawMessage)
	walk = func(raw json.RawMessage) {
		var pair []float64
		if json.Unmarshal(raw, &pair) == nil && len(pair) >= 2 {
			sumLon += pair[0]
			sumLat += pair[1]
			n++
			return
		}
		var nested []json.RawMessage
		if json.Unmarshal(raw, &nested) == nil {
			for _, c := range nested {
				walk(c)
			}
		}
	}
	walk(coords)
	if n == 0 {
		return 0, 0, false
	}
	return sumLon / float64(n), sumLat / float64(n), true
}
