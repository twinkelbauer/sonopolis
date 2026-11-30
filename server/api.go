package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
)

// Routes implement docs/api/openapi.yaml. Keep them in sync with the spec.
func routes(s *Store, hub *Hub, tel *Telemetry) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /ws", hub)

	mux.HandleFunc("GET /points", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		limit := 100
		if v := q.Get("limit"); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 || n > 1000 {
				writeErr(w, http.StatusBadRequest, "limit must be an integer between 1 and 1000")
				return
			}
			limit = n
		}
		var bbox *BBox
		if v := q.Get("bbox"); v != "" {
			b, err := parseBBox(v)
			if err != nil {
				writeErr(w, http.StatusBadRequest, err.Error())
				return
			}
			bbox = b
		}
		writeJSON(w, http.StatusOK, s.List(q.Get("label"), bbox, limit))
	})

	mux.HandleFunc("POST /points", func(w http.ResponseWriter, r *http.Request) {
		in, ok := decodeInput(w, r)
		if !ok {
			return
		}
		writeJSON(w, http.StatusCreated, s.Create(in))
	})

	mux.HandleFunc("GET /points/{id}", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.Get(r.PathValue("id"))
		if !ok {
			writeErr(w, http.StatusNotFound, "point not found")
			return
		}
		writeJSON(w, http.StatusOK, p)
	})

	mux.HandleFunc("PUT /points/{id}", func(w http.ResponseWriter, r *http.Request) {
		in, ok := decodeInput(w, r)
		if !ok {
			return
		}
		p, found := s.Replace(r.PathValue("id"), in)
		if !found {
			writeErr(w, http.StatusNotFound, "point not found")
			return
		}
		writeJSON(w, http.StatusOK, p)
	})

	mux.HandleFunc("DELETE /points/{id}", func(w http.ResponseWriter, r *http.Request) {
		if !s.Delete(r.PathValue("id")) {
			writeErr(w, http.StatusNotFound, "point not found")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		h := tel.Last()
		status := http.StatusOK
		if h.Status != "ok" {
			status = http.StatusServiceUnavailable
		}
		writeJSON(w, status, h)
	})

	mux.HandleFunc("GET /labels", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, s.Labels())
	})

	return cors(logErrors(mux))
}

func parseBBox(v string) (*BBox, error) {
	parts := strings.Split(v, ",")
	if len(parts) != 4 {
		return nil, fmt.Errorf("bbox must be minLon,minLat,maxLon,maxLat")
	}
	var f [4]float64
	for i, p := range parts {
		n, err := strconv.ParseFloat(strings.TrimSpace(p), 64)
		if err != nil {
			return nil, fmt.Errorf("bbox must be minLon,minLat,maxLon,maxLat")
		}
		f[i] = n
	}
	return &BBox{f[0], f[1], f[2], f[3]}, nil
}

func decodeInput(w http.ResponseWriter, r *http.Request) (PointInput, bool) {
	var in PointInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return in, false
	}
	switch {
	case in.Lat == nil || *in.Lat < -90 || *in.Lat > 90:
		writeErr(w, http.StatusBadRequest, "lat is required and must be between -90 and 90")
	case in.Lon == nil || *in.Lon < -180 || *in.Lon > 180:
		writeErr(w, http.StatusBadRequest, "lon is required and must be between -180 and 180")
	case in.Value == nil:
		writeErr(w, http.StatusBadRequest, "value is required")
	case in.Label == "":
		writeErr(w, http.StatusBadRequest, "label is required")
	default:
		return in, true
	}
	return in, false
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("X-Error-Message", msg) // read by logErrors
	writeJSON(w, status, map[string]string{"message": msg})
}

// statusRecorder captures the status code so logErrors can report failed requests.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// Hijack keeps WebSocket upgrades working through the wrapper.
func (r *statusRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hj, ok := r.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("response writer does not support hijacking")
	}
	r.status = http.StatusSwitchingProtocols
	return hj.Hijack()
}

func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// logErrors logs every request that ends in 4xx/5xx and turns panics into logged 500s.
func logErrors(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		start := time.Now()
		defer func() {
			if p := recover(); p != nil {
				log.Printf("[http] PANIC %s %s: %v\n%s", r.Method, r.URL, p, debug.Stack())
				writeErr(rec, http.StatusInternalServerError, "internal error")
			}
			if rec.status >= 400 {
				log.Printf("[http] %s %s -> %d (%s): %s", r.Method, r.URL, rec.status,
					time.Since(start).Round(time.Millisecond), w.Header().Get("X-Error-Message"))
			}
		}()
		h.ServeHTTP(rec, r)
	})
}

func cors(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		h.ServeHTTP(w, r)
	})
}
