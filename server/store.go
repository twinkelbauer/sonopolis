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
	ID           string    `json:"id"`
	Lat          float64   `json:"lat"`
	Lon          float64   `json:"lon"`
	Value        float64   `json:"value"`
	Label        string    `json:"label"`
	Kind         string    `json:"kind,omitempty"`
	Intersection string    `json:"intersection,omitempty"`
	Group        string    `json:"group,omitempty"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

// Change is emitted after every mutation that alters a point. Point is nil for deletes.
type Change struct {
	ID    string
	Point *Point
	Prev  *float64 // previous value, nil if the point is new or deleted
}

// Store is an in-memory, concurrency-safe point store. Ingesters and the HTTP API both write to it.
type Store struct {
	mu       sync.RWMutex
	points   map[string]*Point
	OnChange func(Change) // called outside the lock; set before starting ingesters
}

func NewStore() *Store { return &Store{points: map[string]*Point{}} }

func (s *Store) emit(c Change) {
	if s.OnChange != nil {
		s.OnChange(c)
	}
}

func newID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return "p_" + hex.EncodeToString(b)
}

// Upsert creates or replaces a point with a known id (used by ingesters). Emits only if something changed.
func (s *Store) Upsert(p Point) {
	s.mu.Lock()
	old, existed := s.points[p.ID]
	if existed && *old == p {
		s.mu.Unlock()
		return
	}
	var prev *float64
	if existed {
		v := old.Value
		prev = &v
	}
	cp := p
	s.points[p.ID] = &cp
	s.mu.Unlock()
	s.emit(Change{ID: p.ID, Point: &p, Prev: prev})
}

// SetValue updates value and timestamp of an existing point. Returns false if unknown.
// Emits only when the value actually changes (repeats of the same state are not events).
func (s *Store) SetValue(id string, v float64, at time.Time) bool {
	s.mu.Lock()
	p, ok := s.points[id]
	if !ok {
		s.mu.Unlock()
		return false
	}
	prev := p.Value
	p.UpdatedAt = at
	if prev == v {
		s.mu.Unlock()
		return true
	}
	p.Value = v
	cp := *p
	s.mu.Unlock()
	s.emit(Change{ID: id, Point: &cp, Prev: &prev})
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
	if _, ok := s.Get(id); !ok {
		return Point{}, false
	}
	p := Point{ID: id, Lat: *in.Lat, Lon: *in.Lon, Value: *in.Value, Label: in.Label, UpdatedAt: time.Now().UTC()}
	s.Upsert(p)
	return p, true
}

func (s *Store) Delete(id string) bool {
	s.mu.Lock()
	if _, ok := s.points[id]; !ok {
		s.mu.Unlock()
		return false
	}
	delete(s.points, id)
	s.mu.Unlock()
	s.emit(Change{ID: id})
	return true
}

type BBox struct{ MinLon, MinLat, MaxLon, MaxLat float64 }

func (b *BBox) contains(p *Point) bool {
	if b == nil {
		return true
	}
	return p.Lon >= b.MinLon && p.Lon <= b.MaxLon && p.Lat >= b.MinLat && p.Lat <= b.MaxLat
}

// List returns points sorted by id so pagination by limit is deterministic. limit <= 0 means no limit.
func (s *Store) List(label string, bbox *BBox, limit int) []Point {
	s.mu.RLock()
	out := make([]Point, 0, 64)
	for _, p := range s.points {
		if label != "" && p.Label != label {
			continue
		}
		if !bbox.contains(p) {
			continue
		}
		out = append(out, *p)
	}
	s.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// Filter returns all points matching keep, unsorted (cheaper than List for WebSocket snapshots).
func (s *Store) Filter(keep func(*Point) bool) []Point {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]Point, 0, 64)
	for _, p := range s.points {
		if keep(p) {
			out = append(out, *p)
		}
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

func (s *Store) Count() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.points)
}
