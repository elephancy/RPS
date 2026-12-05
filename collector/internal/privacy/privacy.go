package privacy

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"unicode"

	signalLogger "go.mau.fi/libsignal/logger"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
)

// ParticipantKey encodes the first 16 bytes of HMAC-SHA256 as lowercase hex.
func ParticipantKey(salt, canonicalJID string) string {
	mac := hmac.New(sha256.New, []byte(salt))
	mac.Write([]byte(canonicalJID))
	return hex.EncodeToString(mac.Sum(nil)[:16])
}

var identifyingName = regexp.MustCompile(`(?i)@(?:s\.whatsapp\.net|lid|c\.us)\b|\p{Nd}(?:[\s\p{Zs}()+.-]*\p{Nd}){6}`)

func PushNameHint(raw string) string {
	name := strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.In(r, unicode.Cf) {
			return -1
		}
		return r
	}, raw))
	if identifyingName.MatchString(name) {
		return ""
	}
	runes := []rune(name)
	if len(runes) > 120 {
		name = string(runes[:120])
	}
	return name
}

// ScopedMsgSecretStore only retains secrets needed to decrypt target-group reactions.
// An empty target disables message-secret storage for discovery mode.
type ScopedMsgSecretStore struct {
	Store          store.MsgSecretStore
	LIDs           store.LIDStore
	TargetGroupJID string
}

var _ store.MsgSecretStore = (*ScopedMsgSecretStore)(nil)

func (s *ScopedMsgSecretStore) includes(chat types.JID) bool {
	return s.TargetGroupJID != "" && chat.String() == s.TargetGroupJID
}

func (s *ScopedMsgSecretStore) PutMessageSecret(ctx context.Context, chat, sender types.JID, id types.MessageID, secret []byte) error {
	if !s.includes(chat) {
		return nil
	}
	return s.Store.PutMessageSecret(ctx, chat, sender, id, secret)
}

func (s *ScopedMsgSecretStore) PutMessageSecrets(ctx context.Context, inserts []store.MessageSecretInsert) error {
	var scoped []store.MessageSecretInsert
	for _, insert := range inserts {
		if s.includes(insert.Chat) {
			scoped = append(scoped, insert)
		}
	}
	if len(scoped) == 0 {
		return nil
	}
	return s.Store.PutMessageSecrets(ctx, scoped)
}

func (s *ScopedMsgSecretStore) GetMessageSecret(ctx context.Context, chat, sender types.JID, id types.MessageID) ([]byte, types.JID, error) {
	if !s.includes(chat) {
		return nil, types.EmptyJID, nil
	}
	secret, actualSender, err := s.Store.GetMessageSecret(ctx, chat, sender, id)
	if err != nil || len(secret) != 0 || s.LIDs == nil {
		return secret, actualSender, err
	}
	// SQLStore checks its persisted LID map. Resolve the alternate sender from
	// memory so decryption still works when the target uses the other address.
	var alternate types.JID
	switch sender.Server {
	case types.HiddenUserServer:
		alternate, err = s.LIDs.GetPNForLID(ctx, sender)
	case types.DefaultUserServer:
		alternate, err = s.LIDs.GetLIDForPN(ctx, sender)
	}
	if err != nil || alternate.IsEmpty() {
		return nil, types.EmptyJID, err
	}
	return s.Store.GetMessageSecret(ctx, chat, alternate, id)
}

type silentSignalLogger struct{}

func (silentSignalLogger) Debug(string, string)   {}
func (silentSignalLogger) Info(string, string)    {}
func (silentSignalLogger) Warning(string, string) {}
func (silentSignalLogger) Error(string, string)   {}
func (silentSignalLogger) Configure(string)       {}

func SilenceSignalLogger() {
	var logger signalLogger.Loggable = silentSignalLogger{}
	signalLogger.Setup(&logger)
}
