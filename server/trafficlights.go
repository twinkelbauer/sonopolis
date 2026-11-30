package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"
)

// Traffic Lights Data Hamburg (TLD).
// Each Thing is a lane connection; its "primary_signal" datastream carries the signal state:
// 0=dark, 1=red, 2=amber, 3=green, 4=red-amber, 5=amber-flashing, 6=green-flashing, 9=unknown.
// That raw state is the point's value.
const (
	tldHTTP           = "https://tld.iot.hamburg.de/v1.1"
	tldMQTT           = "tcp://tld.iot.hamburg.de:1883"
	labelTrafficLight = "traffic lights"
	stateUnknown      = 9
)

// The firehose topic: every observation on the server (~700 msgs/s), with the datastream id expanded
// so we can map it to a point. One subscription instead of 20k per-datastream topics.
const tldTopic = "v1.1/Observations?$select=phenomenonTime,result&$expand=Datastream($select=id,properties/layerName)"

func lightID(datastreamID int64) string { return fmt.Sprintf("tl_%d", datastreamID) }

// signalGroup identifies the lanes that switch together (one intersection's signal group, e.g. "353:K5").
// Falls back to "" when either part is missing, so those lights stay individual.
func signalGroup(intersection, group string) string {
	if intersection == "" || group == "" {
		return ""
	}
	return intersection + ":" + group
}

// laneKind maps TLD laneType values (e.g. "KFZ/Radfahrer", "Fußgänger") to the frontend's SignalKind.
func laneKind(laneType string) string {
	switch {
	case strings.Contains(laneType, "Fußgänger"):
		return "pedestrian"
	case strings.Contains(laneType, "KFZ"), strings.Contains(laneType, "Bus"):
		return "car"
	case strings.Contains(laneType, "Radfahrer"):
		return "bike"
	default:
		return "other"
	}
}

// lastSeen buffers states for lights not registered yet (MQTT starts before the geometry load finishes).
var lastSeen sync.Map // id -> Point (only Value and UpdatedAt are used)

// loadTrafficLights registers one point per primary_signal datastream, positioned at its lane's centroid.
func loadTrafficLights(ctx context.Context, s *Store) error {
	restoreOnce.Do(func() {
		if n := restoreLights(s); n > 0 {
			log.Printf("[lights] restored %d traffic lights from cache", n)
		}
	})
	q := url.Values{
		"$top":    {"1000"},
		"$select": {"@iot.id,properties"},
		"$expand": {"Locations($select=location),Datastreams($filter=properties/layerName eq 'primary_signal';$select=@iot.id,properties)"},
	}
	n, noGeom := 0, 0
	now := time.Now().UTC()
	err := fetchAll(ctx, tldHTTP, "/Things", q, func(raw json.RawMessage) error {
		var things []struct {
			Properties struct {
				LaneType        string `json:"laneType"`
				TrafficLightsID string `json:"trafficLightsID"`
			} `json:"properties"`
			Locations   []Location `json:"Locations"`
			Datastreams []struct {
				ID         int64 `json:"@iot.id"`
				Properties struct {
					SignalGroupID string `json:"signalGroupID"`
				} `json:"properties"`
			} `json:"Datastreams"`
		}
		if err := json.Unmarshal(raw, &things); err != nil {
			return err
		}
		for _, t := range things {
			if len(t.Locations) == 0 {
				noGeom++
				continue
			}
			lon, lat, ok := t.Locations[0].centroid()
			if !ok {
				noGeom++
				continue
			}
			for _, ds := range t.Datastreams {
				id := lightID(ds.ID)
				if _, exists := s.Get(id); exists {
					continue // keep live state on reload
				}
				p := Point{
					ID: id, Lat: lat, Lon: lon, Value: stateUnknown, Label: labelTrafficLight, UpdatedAt: now,
					Kind:         laneKind(t.Properties.LaneType),
					Intersection: t.Properties.TrafficLightsID,
					Group:        signalGroup(t.Properties.TrafficLightsID, ds.Properties.SignalGroupID),
				}
				if seen, ok := lastSeen.LoadAndDelete(id); ok {
					p.Value, p.UpdatedAt = seen.(Point).Value, seen.(Point).UpdatedAt
				}
				s.Upsert(p)
				n++
			}
		}
		return nil
	})
	log.Printf("[lights] registered %d new traffic lights (%d things skipped: no usable location)", n, noGeom)
	if err == nil {
		saveLights(s) // only after a complete load, so a partial fetch never replaces a good cache
	}
	return err
}

// streamTrafficLights subscribes to the TLD MQTT firehose and updates point values live.
// paho reconnects automatically; we resubscribe in OnConnect.
func streamTrafficLights(s *Store) mqtt.Client {
	handler := func(_ mqtt.Client, m mqtt.Message) {
		var obs struct {
			PhenomenonTime string          `json:"phenomenonTime"`
			Result         json.RawMessage `json:"result"` // number for signals, bool for detectors
			Datastream     struct {
				ID         int64 `json:"@iot.id"`
				Properties struct {
					LayerName string `json:"layerName"`
				} `json:"properties"`
			} `json:"Datastream"`
		}
		mqttMsgs.Add(1)
		if err := json.Unmarshal(m.Payload(), &obs); err != nil {
			mqttErrs.report("bad payload: %v: %s", err, snippet(m.Payload()))
			return
		}
		if obs.Datastream.Properties.LayerName != "primary_signal" {
			return
		}
		mqttSignals.Add(1)
		var result float64
		if err := json.Unmarshal(obs.Result, &result); err != nil {
			mqttErrs.report("bad primary_signal result on datastream %d: %s", obs.Datastream.ID, obs.Result)
			return
		}
		at, err := time.Parse(time.RFC3339, obs.PhenomenonTime)
		if err != nil {
			mqttErrs.report("bad phenomenonTime %q on datastream %d: %v", obs.PhenomenonTime, obs.Datastream.ID, err)
			at = time.Now().UTC()
		}
		id := lightID(obs.Datastream.ID)
		if !s.SetValue(id, result, at) {
			lastSeen.Store(id, Point{Value: result, UpdatedAt: at})
		}
	}

	host, _ := os.Hostname()
	opts := mqtt.NewClientOptions().
		AddBroker(tldMQTT).
		// Stable per process and recognisable (contact: see userAgent); MQTT has no User-Agent header.
		SetClientID(fmt.Sprintf("sonopolis-%s-%d", host, os.Getpid())).
		SetCleanSession(true).
		SetKeepAlive(60 * time.Second).
		SetAutoReconnect(true).
		SetConnectRetry(true).
		SetConnectRetryInterval(10 * time.Second).
		SetMaxReconnectInterval(2 * time.Minute).
		SetOnConnectHandler(func(c mqtt.Client) {
			log.Printf("[lights] mqtt connected, subscribing")
			if t := c.Subscribe(tldTopic, 0, handler); t.Wait() && t.Error() != nil {
				log.Printf("[lights] subscribe failed: %v", t.Error())
			}
		}).
		SetConnectionLostHandler(func(_ mqtt.Client, err error) {
			log.Printf("[lights] mqtt connection lost: %v", err)
		}).
		SetReconnectingHandler(func(_ mqtt.Client, _ *mqtt.ClientOptions) {
			log.Printf("[lights] mqtt reconnecting to %s", tldMQTT)
		})
	c := mqtt.NewClient(opts)
	t := c.Connect() // non-blocking with ConnectRetry
	go func() {
		if t.Wait() && t.Error() != nil {
			log.Printf("[lights] mqtt connect failed: %v", t.Error())
		}
	}()
	go logMQTTRate()
	return c
}

// Inbound message counters, logged once a minute so upstream traffic stays visible.
var mqttMsgs, mqttSignals atomic.Int64

func logMQTTRate() {
	for range time.Tick(time.Minute) {
		log.Printf("[lights] mqtt %d msgs/min (%d primary_signal)", mqttMsgs.Swap(0), mqttSignals.Swap(0))
	}
}

// rateLog logs at most once per interval and reports how many messages were suppressed,
// so a broken firehose stays visible without flooding the log (~700 msgs/s).
type rateLog struct {
	mu         sync.Mutex
	prefix     string
	every      time.Duration
	last       time.Time
	suppressed int
}

var mqttErrs = &rateLog{prefix: "[lights] mqtt", every: 10 * time.Second}

func (r *rateLog) report(format string, args ...any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if time.Since(r.last) < r.every {
		r.suppressed++
		return
	}
	msg := fmt.Sprintf(format, args...)
	if r.suppressed > 0 {
		msg += fmt.Sprintf(" (+%d similar suppressed)", r.suppressed)
	}
	log.Printf("%s %s", r.prefix, msg)
	r.last, r.suppressed = time.Now(), 0
}
