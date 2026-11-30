package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/url"
	"time"
)

// Car counts from Hamburg's infrared detectors (iot.hamburg.de, service HH_STA_Verkehrsdaten_Kfz_Infrarotdetektoren).
// One point per counting station; value = vehicles counted in the latest 5-minute interval.
// New intervals normally arrive ~2-3 min after they end, but the feed has multi-hour outages; check updatedAt.
const (
	staHTTP   = "https://iot.hamburg.de/v1.1"
	labelCars = "cars"
	carsEvery = 5 * time.Minute
)

func loadCars(ctx context.Context, s *Store) error {
	q := url.Values{
		"$top":    {"200"},
		"$select": {"@iot.id"},
		"$filter": {"properties/layerName eq 'Anzahl_Kfz_Zaehlstelle_5-Min' and not substringof('veraltet',name)"},
		"$expand": {"Thing($select=@iot.id;$expand=Locations($select=location)),Observations($top=1;$orderby=phenomenonTime desc;$select=phenomenonTime,result)"},
	}
	n, noGeom, noObs := 0, 0, 0
	err := fetchAll(ctx, staHTTP, "/Datastreams", q, func(raw json.RawMessage) error {
		var streams []struct {
			ID    int64 `json:"@iot.id"`
			Thing struct {
				Locations []Location `json:"Locations"`
			} `json:"Thing"`
			Observations []struct {
				PhenomenonTime string  `json:"phenomenonTime"`
				Result         float64 `json:"result"`
			} `json:"Observations"`
		}
		if err := json.Unmarshal(raw, &streams); err != nil {
			return err
		}
		for _, ds := range streams {
			if len(ds.Observations) == 0 {
				noObs++
				continue
			}
			if len(ds.Thing.Locations) == 0 {
				noGeom++
				continue
			}
			lon, lat, ok := ds.Thing.Locations[0].centroid()
			if !ok {
				noGeom++
				continue
			}
			obs := ds.Observations[0]
			s.Upsert(Point{
				ID: fmt.Sprintf("car_%d", ds.ID), Lat: lat, Lon: lon,
				Value: obs.Result, Label: labelCars, UpdatedAt: intervalEnd(obs.PhenomenonTime),
			})
			n++
		}
		return nil
	})
	log.Printf("[cars] updated %d counting stations (skipped: %d without observations, %d without usable location)", n, noObs, noGeom)
	return err
}

// intervalEnd parses "start/end" (or a single instant) and returns the last timestamp.
func intervalEnd(v string) time.Time {
	for i := len(v) - 1; i >= 0; i-- {
		if v[i] == '/' {
			v = v[i+1:]
			break
		}
	}
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		log.Printf("[cars] bad phenomenonTime %q: %v", v, err)
		return time.Now().UTC()
	}
	return t
}
