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
    sent_at INTEGER NOT NULL,
    snippet TEXT NOT NULL DEFAULT ''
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

type TopMessage struct {
	AuthorKey string `json:"authorKey"`
	Snippet   string `json:"snippet"`
	Reacts    int64  `json:"reacts"`
	DateKey   string `json:"dateKey"`
}

type Snapshot struct {
	DateKey            string             `json:"dateKey"`
	GeneratedAt        time.Time          `json:"generatedAt"`
	Participants       []ParticipantTotal `json:"participants"`
	TopMessagesToday   []TopMessage       `json:"topMessagesToday"`
	TopMessagesAllTime []TopMessage       `json:"topMessagesAllTime"`
}

type ReactionsStore struct {
	db            *sql.DB
	cairo         *time.Location
	legacyChatJID string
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
	return OpenWithLegacyChat(ctx, path, "")
}

// OpenWithLegacyChat allows older single-group rows to be rekeyed when their message ID is seen again.
func OpenWithLegacyChat(ctx context.Context, path, legacyChatJID string) (*ReactionsStore, error) {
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
	if err := ensureSnippetColumn(ctx, db); err != nil {
		db.Close()
		return nil, err
	}
	return &ReactionsStore{db: db, cairo: cairo, legacyChatJID: legacyChatJID}, nil
}

func ensureSnippetColumn(ctx context.Context, db *sql.DB) error {
	const check = `SELECT EXISTS (SELECT 1 FROM pragma_table_info('messages') WHERE name = 'snippet')`
	var exists bool
	if err := db.QueryRowContext(ctx, check).Scan(&exists); err != nil || exists {
		return err
	}
	_, err := db.ExecContext(ctx, `ALTER TABLE messages ADD COLUMN snippet TEXT NOT NULL DEFAULT ''`)
	if err != nil {
		// Another opener may have added the column since the first check.
		if checkErr := db.QueryRowContext(ctx, check).Scan(&exists); checkErr == nil && exists {
			return nil
		}
	}
	return err
}

func (s *ReactionsStore) Close() error {
	return s.db.Close()
}

func (s *ReactionsStore) RecordMessage(ctx context.Context, chatJID, messageID string, author Participant, sentAt time.Time, snippet string) (bool, error) {
	if chatJID == "" || messageID == "" || author.Key == "" || sentAt.IsZero() {
		return false, errors.New("incomplete message metadata")
	}
	// The media tags are fixed. All other snippets are capped by the teaser's five-rune rule.
	switch snippet {
	case "[photo]", "[video]", "[sticker]", "[voice]", "[audio]", "[file]":
	default:
		snippet = privacy.MessageTeaser(snippet)
	}
	hash := messageHash(chatJID + ":" + messageID)
	return s.withParticipant(ctx, author, sentAt, func(tx *sql.Tx) (sql.Result, error) {
		if err := s.rekeyLegacyMessage(ctx, tx, chatJID, messageID, hash); err != nil {
			return nil, err
		}
		return tx.ExecContext(ctx, `
			INSERT INTO messages (msg_hash, author_key, sent_at, snippet) VALUES (?, ?, ?, ?)
			ON CONFLICT (msg_hash) DO UPDATE SET snippet = excluded.snippet
			WHERE messages.author_key = excluded.author_key AND messages.snippet = '' AND excluded.snippet <> ''`,
			hash, author.Key, sentAt.Unix(), snippet)
	})
}

func (s *ReactionsStore) ApplyReaction(ctx context.Context, chatJID, targetID string, reactor Participant, text string, reactedAt time.Time) (bool, error) {
	if chatJID == "" || targetID == "" || reactor.Key == "" || reactedAt.IsZero() {
		return false, errors.New("incomplete reaction metadata")
	}
	hash := messageHash(chatJID + ":" + targetID)
	return s.withParticipant(ctx, reactor, reactedAt, func(tx *sql.Tx) (sql.Result, error) {
		if err := s.rekeyLegacyMessage(ctx, tx, chatJID, targetID, hash); err != nil {
			return nil, err
		}
		if strings.TrimSpace(text) == "" {
			return tx.ExecContext(ctx, "DELETE FROM reactions WHERE msg_hash=? AND reactor_key=?", hash, reactor.Key)
		}
		return tx.ExecContext(ctx, `
			INSERT INTO reactions (msg_hash, reactor_key, reacted_at, date_key) VALUES (?, ?, ?, ?)
			ON CONFLICT (msg_hash, reactor_key) DO UPDATE SET reacted_at=excluded.reacted_at, date_key=excluded.date_key
			WHERE reactions.reacted_at <> excluded.reacted_at OR reactions.date_key <> excluded.date_key`,
			hash, reactor.Key, reactedAt.Unix(), s.dateKey(reactedAt))
	})
}

func (s *ReactionsStore) rekeyLegacyMessage(ctx context.Context, tx *sql.Tx, chatJID, id, hash string) error {
	if chatJID != s.legacyChatJID {
		return nil
	}
	legacyHash := messageHash(id)
	if _, err := tx.ExecContext(ctx, `UPDATE messages SET msg_hash = ? WHERE msg_hash = ?`, hash, legacyHash); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `UPDATE reactions SET msg_hash = ? WHERE msg_hash = ?`, hash, legacyHash)
	return err
}

func (s *ReactionsStore) withParticipant(ctx context.Context, participant Participant, at time.Time, apply func(*sql.Tx) (sql.Result, error)) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	participantResult, err := tx.ExecContext(ctx, `
		INSERT INTO participants (participant_key, push_name_hint, updated_at) VALUES (?, ?, ?)
		ON CONFLICT (participant_key) DO UPDATE SET
		    push_name_hint = CASE WHEN excluded.push_name_hint <> '' THEN excluded.push_name_hint ELSE participants.push_name_hint END,
		    updated_at = excluded.updated_at
		WHERE excluded.updated_at > participants.updated_at OR
		      (excluded.updated_at = participants.updated_at AND excluded.push_name_hint <> '' AND
		       excluded.push_name_hint <> participants.push_name_hint)`, participant.Key, privacy.PushNameHint(participant.Hint), at.Unix())
	if err != nil {
		return false, err
	}
	result, err := apply(tx)
	if err != nil {
		return false, err
	}
	participantRows, err := participantResult.RowsAffected()
	if err != nil {
		return false, err
	}
	changedRows, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return participantRows > 0 || changedRows > 0, nil
}

func (s *ReactionsStore) EnsureParticipants(ctx context.Context, participants []Participant, at time.Time) (bool, error) {
	if len(participants) == 0 {
		return false, nil
	}
	if at.IsZero() {
		return false, errors.New("incomplete participant timestamp")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var changed int64
	for _, participant := range participants {
		if participant.Key == "" {
			continue
		}
		res, err := tx.ExecContext(ctx, `
			INSERT INTO participants (participant_key, push_name_hint, updated_at) VALUES (?, ?, ?)
			ON CONFLICT (participant_key) DO UPDATE SET
			    push_name_hint = excluded.push_name_hint,
			    updated_at = excluded.updated_at
			WHERE excluded.push_name_hint <> '' AND excluded.push_name_hint <> participants.push_name_hint
			  AND excluded.updated_at >= participants.updated_at`,
			participant.Key, privacy.PushNameHint(participant.Hint), at.Unix())
		if err != nil {
			return false, err
		}
		rows, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		changed += rows
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return changed > 0, nil
}

func (s *ReactionsStore) UpdatePushName(ctx context.Context, participant Participant, at time.Time) (bool, error) {
	hint := privacy.PushNameHint(participant.Hint)
	if participant.Key == "" || hint == "" || at.IsZero() {
		return false, nil
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE participants
		SET push_name_hint = ?, updated_at = ?
		WHERE participant_key = ? AND push_name_hint <> ? AND updated_at <= ?`,
		hint, at.Unix(), participant.Key, hint, at.Unix())
	if err != nil {
		return false, err
	}
	rows, err := res.RowsAffected()
	return rows > 0, err
}

func (s *ReactionsStore) BuildSnapshot(ctx context.Context, now time.Time) (Snapshot, error) {
	snapshot := Snapshot{DateKey: s.dateKey(now), GeneratedAt: now.UTC(), Participants: []ParticipantTotal{}}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Snapshot{}, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `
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
	if err := rows.Err(); err != nil {
		return Snapshot{}, err
	}
	snapshot.TopMessagesToday, err = s.topMessages(ctx, tx, sql.NullString{String: snapshot.DateKey, Valid: true})
	if err != nil {
		return Snapshot{}, err
	}
	snapshot.TopMessagesAllTime, err = s.topMessages(ctx, tx, sql.NullString{})
	if err != nil {
		return Snapshot{}, err
	}
	if err := tx.Commit(); err != nil {
		return Snapshot{}, err
	}
	return snapshot, nil
}

func (s *ReactionsStore) topMessages(ctx context.Context, tx *sql.Tx, reactionDate sql.NullString) ([]TopMessage, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT m.author_key, m.snippet, COUNT(r.reactor_key) AS reacts, m.sent_at
		FROM messages m
		JOIN reactions r ON r.msg_hash = m.msg_hash
		WHERE m.snippet <> '' AND (? IS NULL OR r.date_key = ?)
		GROUP BY m.msg_hash
		HAVING COUNT(r.reactor_key) > 0
		ORDER BY reacts DESC, m.sent_at DESC, m.msg_hash ASC
		LIMIT 3`, reactionDate, reactionDate)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	messages := []TopMessage{}
	for rows.Next() {
		var message TopMessage
		var sentAt int64
		if err := rows.Scan(&message.AuthorKey, &message.Snippet, &message.Reacts, &sentAt); err != nil {
			return nil, err
		}
		message.DateKey = s.dateKey(time.Unix(sentAt, 0))
		messages = append(messages, message)
	}
	return messages, rows.Err()
}

func (s *ReactionsStore) dateKey(at time.Time) string {
	return at.In(s.cairo).Format(time.DateOnly)
}

func messageHash(messageID string) string {
	digest := sha256.Sum256([]byte(messageID))
	return hex.EncodeToString(digest[:])
}
