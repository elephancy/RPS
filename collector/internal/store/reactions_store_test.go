package store

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"slices"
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

const testChat = "123@g.us"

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
	if _, err := state.RecordMessage(t.Context(), testChat, id, person, at, ""); err != nil {
		t.Fatal(err)
	}
}

func react(t *testing.T, state *ReactionsStore, id string, person Participant, text string, at time.Time) {
	t.Helper()
	if _, err := state.ApplyReaction(t.Context(), testChat, id, person, text, at); err != nil {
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
	const body = "i am going out to meet a private contact at " + phoneName
	if _, err := state.RecordMessage(t.Context(), testChat, messageID, makeParticipant(author.Key, phoneName), sentAt, body); err != nil {
		t.Fatal(err)
	}
	if _, err := state.RecordMessage(t.Context(), testChat, "phone-message", author, sentAt, phoneName); err != nil {
		t.Fatal(err)
	}
	react(t, state, messageID, reactor, reactionText, sentAt)
	expectedColumns := map[string]string{
		"messages":     "msg_hash,author_key,sent_at,snippet",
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
	for _, secret := range []string{testChat, messageID, reactionText, phoneName, body, "meet a private contact"} {
		if bytes.Contains(contents, []byte(secret)) {
			t.Fatalf("raw input was persisted: %q", secret)
		}
	}
	if !bytes.Contains(contents, []byte("i am go...")) {
		t.Fatal("missing sanitized teaser on disk")
	}
	reopened := testStore(t, path)
	totals(t, reopened, sentAt, author.Key, 1, 1)
	var phoneSnippet string
	if err := reopened.db.QueryRowContext(t.Context(), `SELECT snippet FROM messages WHERE msg_hash = ?`, messageHash(testChat+":phone-message")).Scan(&phoneSnippet); err != nil || phoneSnippet != "" {
		t.Fatalf("phone-only snippet = %q, err = %v", phoneSnippet, err)
	}
}

func TestEmptySnapshotContainsEmptySlices(t *testing.T) {
	state := testStore(t, ":memory:")
	snapshot, err := state.BuildSnapshot(context.Background(), sentAt)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Participants == nil || len(snapshot.Participants) != 0 {
		t.Fatalf("unexpected participants: %+v", snapshot.Participants)
	}
	if snapshot.TopMessagesToday == nil || len(snapshot.TopMessagesToday) != 0 ||
		snapshot.TopMessagesAllTime == nil || len(snapshot.TopMessagesAllTime) != 0 {
		t.Fatalf("unexpected top messages: %+v", snapshot)
	}
}

func TestSnapshotRanksTopThreeMessagesByActiveReactions(t *testing.T) {
	state := testStore(t, ":memory:")
	previous := sentAt.Add(-24 * time.Hour)
	tiedAt := sentAt.Add(2 * time.Minute)
	people := []Participant{reactor, makeParticipant("p3", "Omar"), makeParticipant("p4", "Nour"), makeParticipant("p5", "Lina")}
	for _, fixture := range []struct {
		id, snippet  string
		sent         time.Time
		older, today int
	}{
		{"yesterday", "Movie night", previous, 4, 0},
		{"today-first", "i am going out", sentAt.Add(time.Minute), 0, 3},
		{"tie-one", "[photo]", tiedAt, 0, 2},
		{"tie-two", "Hello world", tiedAt, 0, 2},
		{"tie-earlier", "Hi", sentAt, 0, 2},
		{"hidden", "", sentAt, 0, 4},
		{"unreacted", "[sticker]", tiedAt, 0, 0},
	} {
		if _, err := state.RecordMessage(t.Context(), testChat, fixture.id, author, fixture.sent, fixture.snippet); err != nil {
			t.Fatal(err)
		}
		for _, person := range people[:fixture.older] {
			react(t, state, fixture.id, person, "👍", fixture.sent)
		}
		for _, person := range people[:fixture.today] {
			react(t, state, fixture.id, person, "👍", tiedAt)
		}
	}
	// A removal leaves this teaser unranked, even though its author remains known.
	react(t, state, "unreacted", reactor, "👍", tiedAt)
	react(t, state, "unreacted", reactor, "", tiedAt)
	snapshot, err := state.BuildSnapshot(t.Context(), tiedAt)
	if err != nil {
		t.Fatal(err)
	}
	first := TopMessage{author.Key, "i am go...", 3, "2026-12-04"}
	photo := TopMessage{author.Key, "[photo]", 2, "2026-12-04"}
	hello := TopMessage{author.Key, "Hello...", 2, "2026-12-04"}
	// The hash of 123@g.us:tie-two sorts before the hash of 123@g.us:tie-one.
	wantToday := []TopMessage{first, hello, photo}
	wantAllTime := []TopMessage{{author.Key, "Movie...", 4, "2026-12-03"}, first, hello}
	if !slices.Equal(snapshot.TopMessagesToday, wantToday) || !slices.Equal(snapshot.TopMessagesAllTime, wantAllTime) {
		t.Fatalf("today = %+v, want %+v; all time = %+v, want %+v", snapshot.TopMessagesToday, wantToday, snapshot.TopMessagesAllTime, wantAllTime)
	}
}

func TestOpenMigratesLegacyMessagesAndKeepsTheirReactions(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "legacy.sqlite")
	db, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	const id = "legacy-message"
	const legacySchema = `CREATE TABLE messages (msg_hash TEXT PRIMARY KEY, author_key TEXT NOT NULL, sent_at INTEGER NOT NULL)`
	if _, err := db.ExecContext(ctx, legacySchema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, schema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO messages VALUES (?, ?, ?)`, messageHash(id), author.Key, sentAt.Unix()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO reactions VALUES (?, ?, ?, ?)`, messageHash(id), reactor.Key, sentAt.Unix(), "2026-12-04"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO participants VALUES (?, ?, ?)`, author.Key, author.Hint, sentAt.Unix()); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	state, err := OpenWithLegacyChat(ctx, path, testChat)
	if err != nil {
		t.Fatal(err)
	}
	defer state.Close()
	totals(t, state, sentAt, author.Key, 1, 1)
	snapshot, err := state.BuildSnapshot(ctx, sentAt)
	if err != nil || len(snapshot.TopMessagesAllTime) != 0 {
		t.Fatalf("legacy rows should have blank teasers: %+v (%v)", snapshot, err)
	}
	react(t, state, id, reactor, "", sentAt)
	totals(t, state, sentAt, author.Key, 0, 0)
	react(t, state, id, reactor, "👍", sentAt)
	totals(t, state, sentAt, author.Key, 1, 1)
	if err := state.Close(); err != nil {
		t.Fatal(err)
	}
	reopened := testStore(t, path)
	totals(t, reopened, sentAt, author.Key, 1, 1)
}

func TestEnsureParticipantsSeedsRosterAndUpdatePushNameRefreshesExistingMembers(t *testing.T) {
	ctx := t.Context()
	state := testStore(t, ":memory:")
	changed, err := state.EnsureParticipants(ctx, []Participant{
		makeParticipant("m1", ""),
		makeParticipant("m2", "Rubius"),
	}, sentAt)
	if err != nil || !changed {
		t.Fatalf("initial ensure failed: changed=%v err=%v", changed, err)
	}
	// Repeating the same roster without new hints must not mark a change.
	changed, err = state.EnsureParticipants(ctx, []Participant{
		makeParticipant("m1", ""),
		makeParticipant("m2", ""),
	}, sentAt.Add(time.Minute))
	if err != nil || changed {
		t.Fatalf("idempotent ensure reported change: changed=%v err=%v", changed, err)
	}
	// PushName updates existing participants and ignores unknown keys.
	changed, err = state.UpdatePushName(ctx, makeParticipant("m1", "Safwat"), sentAt.Add(2*time.Minute))
	if err != nil || !changed {
		t.Fatalf("expected pushname update for existing participant: changed=%v err=%v", changed, err)
	}
	changed, err = state.UpdatePushName(ctx, makeParticipant("stranger", "Outside"), sentAt.Add(3*time.Minute))
	if err != nil || changed {
		t.Fatalf("unexpected pushname update for unknown participant: changed=%v err=%v", changed, err)
	}
	snapshot, err := state.BuildSnapshot(ctx, sentAt.Add(3*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, row := range snapshot.Participants {
		got[row.ParticipantKey] = row.PushNameHint
	}
	if len(got) != 2 || got["m1"] != "Safwat" || got["m2"] != "Rubius" {
		t.Fatalf("unexpected roster snapshot: %+v", got)
	}
}
