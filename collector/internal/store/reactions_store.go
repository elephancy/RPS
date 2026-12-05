package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/elephancy/rps/collector/internal/privacy"
	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS messages (
    msg_hash TEXT PRIMARY KEY,
    author_key TEXT NOT NULL,
    sent_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reactions (
    msg_hash TEXT NOT NULL,
    reactor_key TEXT NOT NULL,
    reacted_at INTEGER NOT NULL,
    date_key TEXT NOT NULL,
    PRIMARY KEY (msg_hash, reactor_key)
);
CREATE TABLE IF NOT EXISTS participants (
    participant_key TEXT PRIMARY KEY,
    push_name_hint TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_author_idx ON messages (author_key);
`

type Participant struct {
	Key  string
	Hint string
}

type ParticipantTotal struct {
	ParticipantKey string `json:"participantKey"`
	PushNameHint   string `json:"pushNameHint"`
	TodayReacts    int64  `json:"todayReacts"`
	AllTimeReacts  int64  `json:"allTimeReacts"`
}

type Snapshot struct {
	DateKey      string             `json:"dateKey"`
	GeneratedAt  time.Time          `json:"generatedAt"`
	Participants []ParticipantTotal `json:"participants"`
}

type ReactionsStore struct {
	db    *sql.DB
	cairo *time.Location
}

// OpenSQLite also configures the separate WhatsApp session database.
func OpenSQLite(path string) (*sql.DB, error) {
	if path == ":memory:" {
		return sql.Open("sqlite", path)
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	file, err := os.OpenFile(absolute, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = file.Close(); err != nil {
		return nil, err
	}

	// An absolute file URI preserves spaces, question marks, and Windows drive paths.
	path = filepath.ToSlash(absolute)
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	dsn := url.URL{Scheme: "file", Path: path, RawQuery: "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=temp_store(2)"}
	return sql.Open("sqlite", dsn.String())
}

func Open(ctx context.Context, path string) (*ReactionsStore, error) {
	cairo, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	db, err := OpenSQLite(path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, schema); err != nil {
		db.Close()
		return nil, err
	}
	return &ReactionsStore{db: db, cairo: cairo}, nil
}

func (s *ReactionsStore) Close() error {
	return s.db.Close()
}

func (s *ReactionsStore) RecordMessage(ctx context.Context, messageID string, author Participant, sentAt time.Time) error {
	if messageID == "" || author.Key == "" || sentAt.IsZero() {
		return errors.New("incomplete message metadata")
	}
	return s.withParticipant(ctx, author, sentAt, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `
			INSERT INTO messages (msg_hash, author_key, sent_at) VALUES (?, ?, ?)
			ON CONFLICT (msg_hash) DO NOTHING`, messageHash(messageID), author.Key, sentAt.Unix())
		return err
	})
}

func (s *ReactionsStore) ApplyReaction(ctx context.Context, targetID string, reactor Participant, text string, reactedAt time.Time) error {
	if targetID == "" || reactor.Key == "" || reactedAt.IsZero() {
		return errors.New("incomplete reaction metadata")
	}
	hash := messageHash(targetID)
	return s.withParticipant(ctx, reactor, reactedAt, func(tx *sql.Tx) error {
		if strings.TrimSpace(text) == "" {
			_, err := tx.ExecContext(ctx, "DELETE FROM reactions WHERE msg_hash=? AND reactor_key=?", hash, reactor.Key)
			return err
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO reactions (msg_hash, reactor_key, reacted_at, date_key) VALUES (?, ?, ?, ?)
			ON CONFLICT (msg_hash, reactor_key) DO UPDATE SET reacted_at=excluded.reacted_at, date_key=excluded.date_key`,
			hash, reactor.Key, reactedAt.Unix(), s.dateKey(reactedAt))
		return err
	})
}

func (s *ReactionsStore) withParticipant(ctx context.Context, participant Participant, at time.Time, apply func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO participants (participant_key, push_name_hint, updated_at) VALUES (?, ?, ?)
		ON CONFLICT (participant_key) DO UPDATE SET
		    push_name_hint = CASE WHEN excluded.push_name_hint <> '' THEN excluded.push_name_hint ELSE participants.push_name_hint END,
		    updated_at = excluded.updated_at
		WHERE excluded.updated_at >= participants.updated_at`, participant.Key, privacy.PushNameHint(participant.Hint), at.Unix()); err != nil {
		return err
	}
	if err := apply(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *ReactionsStore) BuildSnapshot(ctx context.Context, now time.Time) (Snapshot, error) {
	snapshot := Snapshot{DateKey: s.dateKey(now), GeneratedAt: now.UTC(), Participants: []ParticipantTotal{}}
	rows, err := s.db.QueryContext(ctx, `
		SELECT p.participant_key, p.push_name_hint, COUNT(CASE WHEN r.date_key = ? THEN 1 END), COUNT(r.reactor_key)
		FROM participants p
		LEFT JOIN messages m ON m.author_key = p.participant_key
		LEFT JOIN reactions r ON r.msg_hash = m.msg_hash
		GROUP BY p.participant_key, p.push_name_hint
		ORDER BY p.participant_key`, snapshot.DateKey)
	if err != nil {
		return Snapshot{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var total ParticipantTotal
		if err := rows.Scan(&total.ParticipantKey, &total.PushNameHint, &total.TodayReacts, &total.AllTimeReacts); err != nil {
			return Snapshot{}, err
		}
		snapshot.Participants = append(snapshot.Participants, total)
	}
	return snapshot, rows.Err()
}

func (s *ReactionsStore) dateKey(at time.Time) string {
	return at.In(s.cairo).Format(time.DateOnly)
}

func messageHash(messageID string) string {
	digest := sha256.Sum256([]byte(messageID))
	return hex.EncodeToString(digest[:])
}
