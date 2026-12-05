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
	TargetGroupJID    string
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
	get := func(key string) string {
		if value, ok := os.LookupEnv(key); ok {
			return value
		}
		return fileEnv[key]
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

	cfg.TargetGroupJID = strings.TrimSpace(get("WA_TARGET_GROUP_JID"))
	if cfg.TargetGroupJID == "" {
		return Config{}, errors.New("WA_TARGET_GROUP_JID is required in live mode")
	}
	cfg.PushInterval = time.Minute
	if value := strings.TrimSpace(get("PUSH_INTERVAL_SECONDS")); value != "" {
		seconds, err := strconv.ParseInt(value, 10, 64)
		if err != nil || seconds <= 0 || seconds > int64((1<<63-1)/time.Second) {
			return Config{}, errors.New("PUSH_INTERVAL_SECONDS must be a positive interval in seconds")
		}
		cfg.PushInterval = time.Duration(seconds) * time.Second
	}
	return cfg, nil
}
