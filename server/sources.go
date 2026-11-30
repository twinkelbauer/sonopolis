package main

import (
	"context"
	"log"
	"time"
)

// Source is one data ingester. Every entry in `sources` starts automatically with the server.
//   - Load runs once at startup, then again every Every (Every == 0: only once).
//   - Stream (optional) starts a long-lived live feed and returns a stop function.
type Source struct {
	Name   string
	Load   func(context.Context, *Store) error
	Every  time.Duration
	Stream func(*Store) (stop func())
}

// Add new data sources here.
var sources = []Source{
	{
		Name:  "lights",
		Load:  loadTrafficLights, // geometry; rarely changes, live state comes via mqtt
		Every: 6 * time.Hour,
		Stream: func(s *Store) func() {
			c := streamTrafficLights(s)
			return func() { c.Disconnect(250) }
		},
	},
	{Name: "cars", Load: loadCars, Every: carsEvery},
}

// startSources launches every source and returns a function that stops the live streams.
func startSources(ctx context.Context, s *Store) (stop func()) {
	var stops []func()
	for _, src := range sources {
		log.Printf("[%s] starting", src.Name)
		if src.Stream != nil {
			stops = append(stops, src.Stream(s))
		}
		if src.Load != nil {
			go runLoad(ctx, s, src)
		}
	}
	return func() {
		for _, f := range stops {
			f()
		}
	}
}

func runLoad(ctx context.Context, s *Store, src Source) {
	for {
		if err := src.Load(ctx, s); err != nil && ctx.Err() == nil {
			log.Printf("[%s] load: %v", src.Name, err)
		}
		if src.Every <= 0 {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(src.Every):
		}
	}
}
