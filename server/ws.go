package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// WebSocket protocol (documented in docs/api/openapi.yaml under /ws):
//
//	client → server  {"type":"subscribe","labels":["traffic lights"],"bbox":[minLon,minLat,maxLon,maxLat],"excludeValues":[9]}
//	                 All filter fields optional (omitted = everything). excludeValues skips points whose
//	                 current value is listed (e.g. 9 = traffic light that never reports). Send again whenever the viewport changes;
//	                 each subscribe replaces the previous filter and is answered with a fresh snapshot.
//	server → client  {"type":"snapshot","points":[Point...]}            all points matching the filter
//	                 {"type":"update","point":Point,"prev":number|null} a point's value changed (prev null = new point)
//	                 {"type":"delete","id":"..."}                       a point was removed
//
// Nothing is sent before the first subscribe. Slow clients that fall too far behind are disconnected.

type subscribeMsg struct {
	Type          string    `json:"type"`
	Labels        []string  `json:"labels"`
	BBox          []float64 `json:"bbox"`
	ExcludeValues []float64 `json:"excludeValues"`
}

type wsFilter struct {
	labels  map[string]bool // nil = all
	bbox    *BBox           // nil = everywhere
	exclude []float64       // values to skip
}

func (f *wsFilter) match(p *Point) bool {
	if f.labels != nil && !f.labels[p.Label] {
		return false
	}
	for _, v := range f.exclude {
		if p.Value == v {
			return false
		}
	}
	return f.bbox.contains(p)
}

type wsClient struct {
	send   chan []byte
	filter *wsFilter // nil until the first subscribe; guarded by Hub.mu
}

type Hub struct {
	mu      sync.RWMutex
	clients map[*wsClient]struct{}
	store   *Store
}

func NewHub(s *Store) *Hub {
	h := &Hub{clients: map[*wsClient]struct{}{}, store: s}
	s.OnChange = h.broadcast
	return h
}

type updateMsg struct {
	Type  string   `json:"type"`
	Point *Point   `json:"point"`
	Prev  *float64 `json:"prev"`
}

type deleteMsg struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

func (h *Hub) broadcast(c Change) {
	var msg []byte
	var slow []*wsClient
	h.mu.RLock()
	for cl := range h.clients {
		f := cl.filter
		if f == nil || (c.Point != nil && !f.match(c.Point)) {
			continue
		}
		if msg == nil {
			if c.Point == nil {
				msg, _ = json.Marshal(deleteMsg{"delete", c.ID})
			} else {
				msg, _ = json.Marshal(updateMsg{"update", c.Point, c.Prev})
			}
		}
		select {
		case cl.send <- msg:
		default: // client is too slow; drop it rather than block ingestion
			slow = append(slow, cl)
		}
	}
	h.mu.RUnlock()
	if len(slow) > 0 {
		log.Printf("[ws] dropping %d slow client(s): send queue full", len(slow))
	}
	for _, cl := range slow {
		h.remove(cl)
	}
}

func (h *Hub) remove(cl *wsClient) {
	h.mu.Lock()
	if _, ok := h.clients[cl]; ok {
		close(cl.send)
		delete(h.clients, cl)
	}
	h.mu.Unlock()
}

func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true, // any origin, like CORS
		// permessage-deflate: snapshots are big, repetitive JSON; the shared window also shrinks small updates.
		CompressionMode: websocket.CompressionContextTakeover,
	})
	if err != nil {
		log.Printf("[ws] accept from %s: %v", r.RemoteAddr, err)
		return
	}
	log.Printf("[ws] client connected: %s", r.RemoteAddr)
	conn.SetReadLimit(64 << 10)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	cl := &wsClient{send: make(chan []byte, 4096)}
	h.mu.Lock()
	h.clients[cl] = struct{}{}
	h.mu.Unlock()
	defer h.remove(cl)

	// Writer: drains the send queue; a closed queue means we were dropped.
	go func() {
		defer cancel()
		ping := time.NewTicker(30 * time.Second)
		defer ping.Stop()
		for {
			select {
			case msg, ok := <-cl.send:
				if !ok {
					conn.Close(websocket.StatusPolicyViolation, "client too slow")
					return
				}
				wctx, c := context.WithTimeout(ctx, 10*time.Second)
				err := conn.Write(wctx, websocket.MessageText, msg)
				c()
				if err != nil {
					if ctx.Err() == nil {
						log.Printf("[ws] write to %s: %v", r.RemoteAddr, err)
					}
					return
				}
			case <-ping.C:
				if err := conn.Ping(ctx); err != nil {
					if ctx.Err() == nil {
						log.Printf("[ws] ping %s: %v", r.RemoteAddr, err)
					}
					return
				}
			case <-ctx.Done():
				return
			}
		}
	}()

	// Reader: handles subscribe messages.
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			if s := websocket.CloseStatus(err); s == websocket.StatusNormalClosure || s == websocket.StatusGoingAway {
				log.Printf("[ws] client disconnected: %s", r.RemoteAddr)
			} else if ctx.Err() == nil {
				log.Printf("[ws] read from %s: %v", r.RemoteAddr, err)
			}
			conn.CloseNow()
			return
		}
		var m subscribeMsg
		if err := json.Unmarshal(data, &m); err != nil || m.Type != "subscribe" {
			log.Printf("[ws] bad message from %s (err=%v): %s", r.RemoteAddr, err, snippet(data))
			h.sendTo(cl, map[string]string{"type": "error", "message": `expected {"type":"subscribe",...}`})
			continue
		}
		f := &wsFilter{exclude: m.ExcludeValues}
		if len(m.Labels) > 0 {
			f.labels = map[string]bool{}
			for _, l := range m.Labels {
				f.labels[l] = true
			}
		}
		if len(m.BBox) == 4 {
			f.bbox = &BBox{m.BBox[0], m.BBox[1], m.BBox[2], m.BBox[3]}
		} else if len(m.BBox) != 0 {
			log.Printf("[ws] bad bbox from %s: %v", r.RemoteAddr, m.BBox)
			h.sendTo(cl, map[string]string{"type": "error", "message": "bbox must be [minLon,minLat,maxLon,maxLat]"})
			continue
		}
		// Hold the hub write lock while swapping the filter and queueing the snapshot, so every
		// change is either in the snapshot or delivered after it (at worst both, which is harmless).
		h.mu.Lock()
		cl.filter = f
		h.queue(cl, map[string]any{"type": "snapshot", "points": h.filtered(f)})
		h.mu.Unlock()
	}
}

func (h *Hub) filtered(f *wsFilter) []Point {
	return h.store.Filter(f.match)
}

// queue must be called with h.mu held (read or write).
func (h *Hub) queue(cl *wsClient, v any) {
	if _, ok := h.clients[cl]; !ok {
		return
	}
	msg, err := json.Marshal(v)
	if err != nil {
		log.Printf("[ws] marshal: %v", err)
		return
	}
	select {
	case cl.send <- msg:
	default:
		log.Printf("[ws] send queue full, dropped %d-byte message", len(msg))
	}
}

func (h *Hub) sendTo(cl *wsClient, v any) {
	h.mu.RLock()
	h.queue(cl, v)
	h.mu.RUnlock()
}
