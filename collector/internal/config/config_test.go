package config

import (
	"os"
	"slices"
	"testing"
	"time"
)

func TestLiveTargetGroupsAndPushInterval(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("RPS_API_URL", "http://localhost:5000")
	t.Setenv("REACT_INGEST_SECRET", "test-ingest")
	t.Setenv("PARTICIPANT_KEY_SALT", "test-salt")
	t.Setenv("WA_MANUAL_HISTORY_SYNC", "true")
	t.Setenv("WA_TARGET_GROUP_JID", " 456@g.us ")
	t.Setenv("WA_TARGET_GROUP_JIDS", "123@g.us, ,789-10@g.us, 123@g.us ")
	t.Setenv("PUSH_INTERVAL_SECONDS", "")
	cfg, err := Load(Live)
	if err != nil || !slices.Equal(cfg.TargetGroupJIDs, []string{"123@g.us", "789-10@g.us"}) || cfg.PushInterval != time.Second {
		t.Fatalf("unexpected config: groups %v, interval %v, error %v", cfg.TargetGroupJIDs, cfg.PushInterval, err)
	}
	t.Setenv("WA_TARGET_GROUP_JIDS", " , ")
	if _, err := Load(Live); err == nil {
		t.Fatal("accepted an explicitly empty group list")
	}
	if err := os.Unsetenv("WA_TARGET_GROUP_JIDS"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PUSH_INTERVAL_SECONDS", "7")
	cfg, err = Load(Live)
	if err != nil || !slices.Equal(cfg.TargetGroupJIDs, []string{"456@g.us"}) || cfg.PushInterval != 7*time.Second {
		t.Fatalf("unexpected legacy config: groups %v, interval %v, error %v", cfg.TargetGroupJIDs, cfg.PushInterval, err)
	}
}
