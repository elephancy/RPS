package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Mode int

const (
	Live Mode = iota
	ListGroups
	Simulate
)

type Config struct {
	TargetGroupJIDs   []string
	APIURL            string
	IngestSecret      string
	ParticipantSalt   string
	DataDir           string
	ProxyURL          string
	ManualHistorySync bool
	PushInterval      time.Duration
}

func Load(mode Mode) (Config, error) {
	fileEnv, err := godotenv.Read()
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return Config{}, errors.New("could not read .env")
	}
	lookup := func(key string) (string, bool) {
		if value, ok := os.LookupEnv(key); ok {
			return value, true
		}
		value, ok := fileEnv[key]
		return value, ok
	}
	get := func(key string) string {
		value, _ := lookup(key)
		return value
	}

	var cfg Config
	if mode != ListGroups {
		cfg.APIURL = strings.TrimSpace(get("RPS_API_URL"))
		cfg.IngestSecret = get("REACT_INGEST_SECRET")
		cfg.ParticipantSalt = get("PARTICIPANT_KEY_SALT")
		if cfg.APIURL == "" || strings.TrimSpace(cfg.IngestSecret) == "" || strings.TrimSpace(cfg.ParticipantSalt) == "" {
			return Config{}, errors.New("RPS_API_URL, REACT_INGEST_SECRET and PARTICIPANT_KEY_SALT are required")
		}
	}
	if mode == Simulate {
		return cfg, nil
	}

	cfg.DataDir = strings.TrimSpace(get("DATA_DIR"))
	if cfg.DataDir == "" {
		cfg.DataDir = "data"
	}
	cfg.ProxyURL = strings.TrimSpace(get("WA_PROXY_URL"))
	cfg.ManualHistorySync = true
	if value := strings.TrimSpace(get("WA_MANUAL_HISTORY_SYNC")); value != "" {
		cfg.ManualHistorySync, err = strconv.ParseBool(value)
		if err != nil {
			return Config{}, errors.New("WA_MANUAL_HISTORY_SYNC must be a boolean")
		}
	}
	if mode == ListGroups {
		return cfg, nil
	}

	groupList, configured := lookup("WA_TARGET_GROUP_JIDS")
	groups := strings.Split(groupList, ",")
	if !configured {
		groups = []string{get("WA_TARGET_GROUP_JID")}
	}
	seen := make(map[string]struct{})
	for _, group := range groups {
		group = strings.TrimSpace(group)
		if _, exists := seen[group]; group != "" && !exists {
			seen[group] = struct{}{}
			cfg.TargetGroupJIDs = append(cfg.TargetGroupJIDs, group)
		}
	}
	if len(cfg.TargetGroupJIDs) == 0 {
		return Config{}, errors.New("WA_TARGET_GROUP_JIDS or WA_TARGET_GROUP_JID is required in live mode")
	}
	cfg.PushInterval = time.Second
	if value := strings.TrimSpace(get("PUSH_INTERVAL_SECONDS")); value != "" {
		seconds, err := strconv.ParseInt(value, 10, 64)
		if err != nil || seconds <= 0 || seconds > int64((1<<63-1)/time.Second) {
			return Config{}, errors.New("PUSH_INTERVAL_SECONDS must be a positive interval in seconds")
		}
		cfg.PushInterval = time.Duration(seconds) * time.Second
	}
	return cfg, nil
}
