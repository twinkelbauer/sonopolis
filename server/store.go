package main

import (
	"crypto/rand"
	"encoding/hex"
	"sort"
	"sync"
	"time"
)

// PointInput and Point mirror docs/api/openapi.yaml.
type PointInput struct {
	Lat   *float64 `json:"lat"`
	Lon   *float64 `json:"lon"`
	Value *float64 `json:"value"`
	Label string   `json:"label"`
}

type Point struct {
	ID        string    `json:"id"`
	Lat       float64   `json:"lat"`
	Lon       float64   `json:"lon"`
	Value     float64   `json:"value"`
	Label     string    `json:"label"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// Store is an in-memory, concurrency-safe point store. Ingesters and the HTTP API both write to it.
type Store struct {
	mu     sync.RWMutex
	points map[string]*Point
}

func NewStore() *Store { return &Store{points: map[string]*Point{}} }

func newID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return "p_" + hex.EncodeToString(b)
}

// Upsert creates or replaces a point with a known id (used by ingesters).
func (s *Store) Upsert(p Point) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := p
	s.points[p.ID] = &cp
}

// SetValue updates value and timestamp of an existing point. Returns false if unknown.
func (s *Store) SetValue(id string, v float64, at time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.points[id]
	if !ok {
		return false
	}
	p.Value = v
	p.UpdatedAt = at
	return true
}

func (s *Store) Get(id string) (Point, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	p, ok := s.points[id]
	if !ok {
		return Point{}, false
	}
	return *p, true
}

func (s *Store) Create(in PointInput) Point {
	p := Point{ID: newID(), Lat: *in.Lat, Lon: *in.Lon, Value: *in.Value, Label: in.Label, UpdatedAt: time.Now().UTC()}
	s.Upsert(p)
	return p
}

func (s *Store) Replace(id string, in PointInput) (Point, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.points[id]; !ok {
		return Point{}, false
	}
	p := Point{ID: id, Lat: *in.Lat, Lon: *in.Lon, Value: *in.Value, Label: in.Label, UpdatedAt: time.Now().UTC()}
	s.points[id] = &p
	return p, true
}

func (s *Store) Delete(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.points[id]; !ok {
		return false
	}
	delete(s.points, id)
	return true
}

type BBox struct{ MinLon, MinLat, MaxLon, MaxLat float64 }

func (b *BBox) contains(p *Point) bool {
	return p.Lon >= b.MinLon && p.Lon <= b.MaxLon && p.Lat >= b.MinLat && p.Lat <= b.MaxLat
}

// List returns points sorted by id so pagination by limit is deterministic.
func (s *Store) List(label string, bbox *BBox, limit int) []Point {
	s.mu.RLock()
	out := make([]Point, 0, 64)
	for _, p := range s.points {
		if label != "" && p.Label != label {
			continue
		}
		if bbox != nil && !bbox.contains(p) {
			continue
		}
		out = append(out, *p)
	}
	s.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func (s *Store) Labels() []string {
	s.mu.RLock()
	seen := map[string]struct{}{}
	for _, p := range s.points {
		seen[p.Label] = struct{}{}
	}
	s.mu.RUnlock()
	out := make([]string, 0, len(seen))
	for l := range seen {
		out = append(out, l)
	}
	sort.Strings(out)
	return out
}
