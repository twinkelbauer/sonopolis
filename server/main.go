// Sonopolis backend: serves docs/api/openapi.yaml, filled with live Hamburg traffic data.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	addr := ":" + envOr("PORT", "8080")
	s := NewStore()
	hub := NewHub(s) // before ingesters start, so no change goes unbroadcast

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// All data sources (see sources.go) start automatically.
	stopSources := startSources(ctx, s)
	defer stopSources()

	tel := NewTelemetry(s, hub)
	go tel.Run(ctx)

	srv := &http.Server{Addr: addr, Handler: routes(s, hub, tel)}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdown); err != nil {
			log.Printf("shutdown: %v", err)
		}
	}()
	log.Printf("listening on %s", addr)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatalf("listen %s: %v", addr, err)
	}
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
