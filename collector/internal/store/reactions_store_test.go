package store

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func makeParticipant(id, hint string) Participant {
	var p Participant
	p.Key = id
	p.Hint = hint
	return p
}

var (
	author  = makeParticipant("p1", "Mina")
	reactor = makeParticipant("p2", "Aya")
	sentAt  = time.Date(2026, 12, 4, 17, 0, 0, 0, time.UTC)
)

func testStore(t *testing.T, path string) *ReactionsStore {
	t.Helper()
	state, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = state.Close() })
	return state
}

func record(t *testing.T, state *ReactionsStore, id string, person Participant, at time.Time) {
	t.Helper()
	if err := state.RecordMessage(t.Context(), id, person, at); err != nil {
		t.Fatal(err)
	}
}

func react(t *testing.T, state *ReactionsStore, id string, person Participant, text string, at time.Time) {
	t.Helper()
	if err := state.ApplyReaction(t.Context(), id, person, text, at); err != nil {
		t.Fatal(err)
	}
}

func totals(t *testing.T, state *ReactionsStore, at time.Time, key string, today, allTime int64) {
	t.Helper()
	snapshot, err := state.BuildSnapshot(t.Context(), at)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range snapshot.Participants {
		if row.ParticipantKey == key {
			if row.TodayReacts != today || row.AllTimeReacts != allTime {
				t.Fatalf("got today=%d all-time=%d, want %d/%d", row.TodayReacts, row.AllTimeReacts, today, allTime)
			}
			return
		}
	}
	t.Fatalf("missing participant %s", key)
}

func TestReactionsCreditAuthorsAndAcceptAllEmoji(t *testing.T) {
	state := testStore(t, ":memory:")
	record(t, state, "message", author, sentAt)
	totals(t, state, sentAt, author.Key, 0, 0)
	react(t, state, "message", reactor, "🔥", sentAt.Add(time.Second))
	totals(t, state, sentAt, author.Key, 1, 1)
	totals(t, state, sentAt, reactor.Key, 0, 0)
	react(t, state, "message", reactor, "😂", sentAt.Add(2*time.Second))
	totals(t, state, sentAt, author.Key, 1, 1)
	third := makeParticipant("p3", "")
	react(t, state, "message", third, "👍", sentAt.Add(3*time.Second))
	totals(t, state, sentAt, author.Key, 2, 2)
	react(t, state, "message", reactor, " \t\n", sentAt.Add(4*time.Second))
	totals(t, state, sentAt, author.Key, 1, 1)
}

func TestSpamToggleKeepsOneActiveRow(t *testing.T) {
	state := testStore(t, ":memory:")
	record(t, state, "message", author, sentAt)
	for range 250 {
		react(t, state, "message", reactor, "❤️", sentAt)
		react(t, state, "message", reactor, "", sentAt)
	}
	assertRows := func(want int) {
		t.Helper()
		var count int
		if err := state.db.QueryRowContext(t.Context(), "SELECT COUNT(*) FROM reactions").Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != want {
			t.Fatalf("got %d reaction rows, want %d", count, want)
		}
		totals(t, state, sentAt, author.Key, int64(want), int64(want))
	}
	assertRows(0)
	react(t, state, "message", reactor, "❤️", sentAt)
	react(t, state, "message", reactor, "😂", sentAt)
	assertRows(1)
	react(t, state, "message", reactor, "", sentAt)
	react(t, state, "message", reactor, "", sentAt)
	assertRows(0)
}

func TestCairoMidnightWinterAndSummer(t *testing.T) {
	for _, tc := range []struct {
		name        string
		midnightUTC time.Time
		beforeDate  string
		afterDate   string
	}{
		{"winter", time.Date(2026, 12, 4, 22, 0, 0, 0, time.UTC), "2026-12-04", "2026-12-05"},
		{"summer", time.Date(2026, 7, 4, 21, 0, 0, 0, time.UTC), "2026-07-04", "2026-07-05"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := testStore(t, ":memory:")
			before := tc.midnightUTC.Add(-time.Second)
			record(t, state, "earlier", author, before)
			react(t, state, "earlier", reactor, "😂", before)
			for _, check := range []struct {
				at    time.Time
				date  string
				today int64
			}{{before, tc.beforeDate, 1}, {tc.midnightUTC, tc.afterDate, 0}} {
				snapshot, err := state.BuildSnapshot(t.Context(), check.at)
				if err != nil {
					t.Fatal(err)
				}
				if snapshot.DateKey != check.date || !snapshot.GeneratedAt.Equal(check.at) {
					t.Fatalf("wrong snapshot time: %+v", snapshot)
				}
				totals(t, state, check.at, author.Key, check.today, 1)
			}
			react(t, state, "earlier", reactor, "🔥", tc.midnightUTC)
			totals(t, state, tc.midnightUTC, author.Key, 1, 1)
		})
	}
}

func TestReactionCanArriveBeforeItsMessage(t *testing.T) {
	state := testStore(t, ":memory:")
	react(t, state, "late-message", reactor, "😂", sentAt.Add(time.Second))
	totals(t, state, sentAt, reactor.Key, 0, 0)
	record(t, state, "late-message", author, sentAt)
	// A repeated message cannot transfer credit.
	record(t, state, "late-message", reactor, sentAt)
	totals(t, state, sentAt, author.Key, 1, 1)
	totals(t, state, sentAt, reactor.Key, 0, 0)
}

func TestDiskStoresOnlyAllowlistedMetadata(t *testing.T) {
	path := filepath.Join(t.TempDir(), "with space # and percent%.sqlite")
	state := testStore(t, path)
	const messageID = "unhashed-message-identifier"
	const reactionText = "reaction-content-must-not-be-stored"
	const phoneName = "+20 (100) 123-4567"
	record(t, state, messageID, makeParticipant(author.Key, phoneName), sentAt)
	react(t, state, messageID, reactor, reactionText, sentAt)
	expectedColumns := map[string]string{
		"messages":     "msg_hash,author_key,sent_at",
		"reactions":    "msg_hash,reactor_key,reacted_at,date_key",
		"participants": "participant_key,push_name_hint,updated_at",
	}
	for table, want := range expectedColumns {
		var got string
		query := "SELECT group_concat(name, ',') FROM pragma_table_info(?)"
		if err := state.db.QueryRowContext(t.Context(), query, table).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("unexpected columns in %s: %s", table, got)
		}
	}
	if err := state.Close(); err != nil {
		t.Fatal(err)
	}
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{messageID, reactionText, phoneName} {
		if bytes.Contains(contents, []byte(secret)) {
			t.Fatalf("raw input was persisted: %q", secret)
		}
	}
	reopened := testStore(t, path)
	totals(t, reopened, sentAt, author.Key, 1, 1)
}

func TestEmptySnapshotContainsAnEmptyParticipantSlice(t *testing.T) {
	state := testStore(t, ":memory:")
	snapshot, err := state.BuildSnapshot(context.Background(), sentAt)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Participants == nil || len(snapshot.Participants) != 0 {
		t.Fatalf("unexpected participants: %+v", snapshot.Participants)
	}
}
