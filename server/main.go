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

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Traffic lights: register geometry, then stream live states. Reload geometry hourly for new lights.
	go func() {
		for {
			if err := loadTrafficLights(ctx, s); err != nil {
				log.Printf("[lights] load: %v", err)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Hour):
			}
		}
	}()
	mq := streamTrafficLights(s)
	defer mq.Disconnect(250)

	go pollCars(ctx, s)

	srv := &http.Server{Addr: addr, Handler: routes(s)}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("listening on %s", addr)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
