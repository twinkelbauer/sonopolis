package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

var httpClient = &http.Client{Timeout: 90 * time.Second}

// fetchAll GETs a SensorThings collection and follows @iot.nextLink, calling onPage for each page's raw values.
func fetchAll(ctx context.Context, base, path string, q url.Values, onPage func(json.RawMessage) error) error {
	next := base + path + "?" + q.Encode()
	for next != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, next, nil)
		if err != nil {
			return err
		}
		res, err := httpClient.Do(req)
		if err != nil {
			return fmt.Errorf("GET %s: %w", next, err)
		}
		body, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil {
			return fmt.Errorf("read %s: %w", next, err)
		}
		if res.StatusCode != http.StatusOK {
			return fmt.Errorf("GET %s: %s: %s", next, res.Status, snippet(body))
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
