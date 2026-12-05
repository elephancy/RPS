package wa

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waAdv"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	waStore "go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/elephancy/rps/collector/internal/config"
	"github.com/elephancy/rps/collector/internal/privacy"
	"github.com/elephancy/rps/collector/internal/store"
)

func TestFirstPairingSaveKeepsStoreRestrictions(t *testing.T) {
	privacy.SilenceSignalLogger()
	ctx := t.Context()
	cfg := config.Config{TargetGroupJID: "123@g.us", DataDir: t.TempDir(), ManualHistorySync: true}
	listener, err := Open(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	device := listener.cli.Store
	jid := types.JID{User: "201001234567", Server: types.DefaultUserServer, Device: 1}
	saveFixtureDevice(t, device, jid, types.NewJID("9999", types.HiddenUserServer))
	if !device.Initialized {
		t.Fatal("test did not exercise the first pairing save")
	}
	if _, ok := device.Contacts.(*waStore.NoopStore); !ok {
		t.Fatal("contacts persistence was restored after pairing")
	}
	if _, ok := device.ChatSettings.(*waStore.NoopStore); !ok {
		t.Fatal("chat settings persistence was restored after pairing")
	}
	if _, ok := device.LIDs.(*memoryLIDs); !ok {
		t.Fatal("account-wide LID persistence was restored after pairing")
	}

	secret := bytes.Repeat([]byte{7}, 32)
	other := types.NewJID("456", types.GroupServer)
	if err := device.MsgSecrets.PutMessageSecret(ctx, other, jid.ToNonAD(), "other-single", secret); err != nil {
		t.Fatal(err)
	}
	if err := device.MsgSecrets.PutMessageSecret(ctx, listener.target, jid.ToNonAD(), "target-single", secret); err != nil {
		t.Fatal(err)
	}
	batch := []waStore.MessageSecretInsert{
		{Chat: other, Sender: jid.ToNonAD(), ID: "other-batch", Secret: secret},
		{Chat: listener.target, Sender: jid.ToNonAD(), ID: "target-batch", Secret: secret},
	}
	if err := device.MsgSecrets.PutMessageSecrets(ctx, batch); err != nil {
		t.Fatal(err)
	}
	// Read below the wrapper to check what physically reached the session store.
	underlying := device.MsgSecrets.(*privacy.ScopedMsgSecretStore).Store
	for _, entry := range append(batch, waStore.MessageSecretInsert{Chat: other, Sender: jid.ToNonAD(), ID: "other-single"},
		waStore.MessageSecretInsert{Chat: listener.target, Sender: jid.ToNonAD(), ID: "target-single"}) {
		got, _, err := underlying.GetMessageSecret(ctx, entry.Chat, entry.Sender, entry.ID)
		if err != nil {
			t.Fatal(err)
		}
		if (entry.Chat == listener.target && !bytes.Equal(got, secret)) || (entry.Chat != listener.target && got != nil) {
			t.Fatalf("unexpected secret scope for %s", entry.ID)
		}
	}
}

func saveFixtureDevice(t *testing.T, device *waStore.Device, jid, lid types.JID) {
	t.Helper()
	device.ID = &jid
	device.LID = lid
	device.Account = &waAdv.ADVSignedDeviceIdentity{
		Details: []byte{1}, AccountSignature: make([]byte, 64),
		AccountSignatureKey: make([]byte, 32), DeviceSignature: make([]byte, 64),
	}
	if err := device.Save(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func TestEncryptedReactionUsesOuterKeyAndAlternateSenderSecret(t *testing.T) {
	privacy.SilenceSignalLogger()
	ctx := t.Context()
	cfg := config.Config{TargetGroupJID: "123@g.us", DataDir: t.TempDir(), ParticipantSalt: "test-salt"}
	listener, err := Open(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	state, err := store.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer state.Close()

	device := listener.cli.Store
	reactorPN := types.NewJID("100000001", types.DefaultUserServer)
	reactorLID := types.NewJID("200000001", types.HiddenUserServer)
	saveFixtureDevice(t, device, reactorPN, reactorLID)
	authorPN := types.NewJID("100000002", types.DefaultUserServer)
	authorLID := types.NewJID("200000002", types.HiddenUserServer)
	if err := device.LIDs.PutManyLIDMappings(ctx, []waStore.LIDMapping{
		{PN: reactorPN, LID: reactorLID}, {PN: authorPN, LID: authorLID},
	}); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 4, 17, 0, 0, 0, time.UTC)
	root := types.MessageInfo{MessageSource: types.MessageSource{Chat: listener.target, Sender: authorPN}, ID: "target", Timestamp: at}
	if err := listener.applyMessage(ctx, state, &events.Message{Info: root, Message: &waE2E.Message{Conversation: proto.String("private message")}}); err != nil {
		t.Fatal(err)
	}
	if err := device.MsgSecrets.PutMessageSecret(ctx, listener.target, authorPN, root.ID, bytes.Repeat([]byte{9}, 32)); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		text string
		want int64
	}{{"🔥", 1}, {"", 0}} {
		encrypted, err := listener.cli.EncryptReaction(ctx, &root, &waE2E.ReactionMessage{
			Key:  &waCommon.MessageKey{RemoteJID: proto.String(listener.target.String()), ID: proto.String(root.ID), Participant: proto.String(authorLID.String())},
			Text: proto.String(tc.text),
		})
		if err != nil {
			t.Fatal(err)
		}
		event := &events.Message{
			Info:    types.MessageInfo{MessageSource: types.MessageSource{Chat: listener.target, Sender: reactorLID}, ID: "encrypted", Timestamp: at},
			Message: &waE2E.Message{EncReactionMessage: encrypted},
		}
		if err := listener.applyMessage(ctx, state, event); err != nil {
			t.Fatal(err)
		}
		snapshot, err := state.BuildSnapshot(ctx, at)
		if err != nil {
			t.Fatal(err)
		}
		var count int64
		for _, row := range snapshot.Participants {
			count += row.TodayReacts
		}
		if count != tc.want {
			t.Fatalf("got %d reactions after applying encrypted %q, want %d", count, tc.text, tc.want)
		}
	}
}

func TestListenerFiltersGroupAndNormalizesLIDAndPN(t *testing.T) {
	privacy.SilenceSignalLogger()
	ctx := t.Context()
	cfg := config.Config{TargetGroupJID: "123@g.us", DataDir: t.TempDir(), ParticipantSalt: "test-salt"}
	listener, err := Open(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	path := filepath.Join(cfg.DataDir, "reactions.sqlite")
	state, err := store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer state.Close()

	author := types.NewJID("201001234567", types.DefaultUserServer)
	pn := types.NewJID("201001234568", types.DefaultUserServer)
	lid := types.NewJID("5678", types.HiddenUserServer)
	if err := listener.cli.Store.LIDs.PutLIDMapping(ctx, lid, pn); err != nil {
		t.Fatal(err)
	}
	rosterLID := types.NewJID("9876", types.HiddenUserServer)
	listener.rosterPNs = map[types.JID]types.JID{rosterLID: pn}
	if got := listener.canonicalSender(ctx, rosterLID, types.EmptyJID); got != pn {
		t.Fatalf("roster did not resolve LID: %s", got)
	}
	at := time.Date(2026, 12, 4, 17, 0, 0, 0, time.UTC)
	message := func(chat, sender types.JID, id, hint string, payload *waE2E.Message) {
		t.Helper()
		if err := listener.applyMessage(ctx, state, &events.Message{
			Info:    types.MessageInfo{MessageSource: types.MessageSource{Chat: chat, Sender: sender}, ID: id, PushName: hint, Timestamp: at},
			Message: payload,
		}); err != nil {
			t.Fatal(err)
		}
	}

	const body = "private-message-body-not-for-disk"
	const media = "private-image-caption-not-for-disk"
	const otherName = "out-of-group-hint-not-for-disk"
	message(listener.target, author, "first", "Author", &waE2E.Message{Conversation: proto.String(body)})
	message(listener.target, author, "second", "Author", &waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String(media)}})
	message(types.NewJID("456", types.GroupServer), pn, "ignored", otherName, &waE2E.Message{Conversation: proto.String(body)})
	message(listener.target, types.NewJID("3333", types.HiddenUserServer), "unresolved", "Unresolved", &waE2E.Message{Conversation: proto.String(body)})

	reaction := &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{
		Key:  &waCommon.MessageKey{RemoteJID: proto.String(listener.target.String()), ID: proto.String("first")},
		Text: proto.String("😂"),
	}}
	message(listener.target, lid, "lid-reaction", "", reaction)
	pnDevice := pn
	pnDevice.Device = 2
	message(listener.target, pnDevice, "pn-reaction", "Reactor", reaction)

	snapshot, err := state.BuildSnapshot(ctx, at)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Participants) != 2 {
		t.Fatalf("expected one author and one reactor, got %+v", snapshot.Participants)
	}
	const authorKey = "a8bb77fe818ccc9292eb9b0834b8d40d"
	for _, participant := range snapshot.Participants {
		if participant.ParticipantKey == authorKey {
			if participant.TodayReacts != 1 || participant.AllTimeReacts != 1 {
				t.Fatalf("reaction split across PN and LID: %+v", snapshot.Participants)
			}
		} else if participant.ParticipantKey != privacy.ParticipantKey(cfg.ParticipantSalt, pn.String()) || participant.PushNameHint != "Reactor" {
			t.Fatalf("unexpected participant: %+v", participant)
		}
	}
	if err := state.Close(); err != nil {
		t.Fatal(err)
	}
	disk, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{body, media, otherName, author.User, pn.User} {
		if bytes.Contains(disk, []byte(raw)) {
			t.Fatalf("raw input was persisted: %q", raw)
		}
	}
}
