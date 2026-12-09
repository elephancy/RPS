package wa

import (
	"bytes"
	"context"
	"errors"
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
	cfg := config.Config{TargetGroupJIDs: []string{"123@g.us", "789-123@g.us"}, DataDir: t.TempDir(), ManualHistorySync: true}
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
	var batch []waStore.MessageSecretInsert
	for _, chat := range []types.JID{other, types.NewJID("123", types.GroupServer), types.NewJID("789-123", types.GroupServer)} {
		if err := device.MsgSecrets.PutMessageSecret(ctx, chat, jid.ToNonAD(), "single", secret); err != nil {
			t.Fatal(err)
		}
		batch = append(batch, waStore.MessageSecretInsert{Chat: chat, Sender: jid.ToNonAD(), ID: "batch", Secret: secret})
	}
	if err := device.MsgSecrets.PutMessageSecrets(ctx, batch); err != nil {
		t.Fatal(err)
	}
	// Read below the wrapper to check what physically reached the session store.
	underlying := device.MsgSecrets.(*privacy.ScopedMsgSecretStore).Store
	for _, entry := range batch {
		for _, id := range []string{entry.ID, "single"} {
			got, _, err := underlying.GetMessageSecret(ctx, entry.Chat, entry.Sender, id)
			if err != nil {
				t.Fatal(err)
			}
			if (entry.Chat != other && !bytes.Equal(got, secret)) || (entry.Chat == other && got != nil) {
				t.Fatalf("unexpected secret scope for %s in %s", id, entry.Chat)
			}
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
	cfg := config.Config{TargetGroupJIDs: []string{"123@g.us", "789@g.us"}, DataDir: t.TempDir(), ParticipantSalt: "test-salt"}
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
	target := types.NewJID("789", types.GroupServer)
	root := types.MessageInfo{MessageSource: types.MessageSource{Chat: target, Sender: authorPN}, ID: "target", Timestamp: at}
	if err := listener.applyMessage(ctx, state, &events.Message{Info: root, Message: &waE2E.Message{Conversation: proto.String("private message")}}); err != nil {
		t.Fatal(err)
	}
	if err := device.MsgSecrets.PutMessageSecret(ctx, target, authorPN, root.ID, bytes.Repeat([]byte{9}, 32)); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		text string
		want int64
	}{{"🔥", 1}, {"", 0}} {
		encrypted, err := listener.cli.EncryptReaction(ctx, &root, &waE2E.ReactionMessage{
			Key:  &waCommon.MessageKey{RemoteJID: proto.String(target.String()), ID: proto.String(root.ID), Participant: proto.String(authorLID.String())},
			Text: proto.String(tc.text),
		})
		if err != nil {
			t.Fatal(err)
		}
		event := &events.Message{
			Info:    types.MessageInfo{MessageSource: types.MessageSource{Chat: target, Sender: reactorLID}, ID: "encrypted", Timestamp: at},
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

func TestListenerAggregatesOverlappingGroupsAndNormalizesLIDAndPN(t *testing.T) {
	privacy.SilenceSignalLogger()
	ctx := t.Context()
	cfg := config.Config{TargetGroupJIDs: []string{"123@g.us", "789@g.us"}, DataDir: t.TempDir(), ParticipantSalt: "test-salt"}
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
	secondAuthor := types.NewJID("201001234569", types.DefaultUserServer)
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
	const media = "hidden image caption never stored"
	const otherName = "out-of-group-hint-not-for-disk"
	firstGroup := types.NewJID("123", types.GroupServer)
	secondGroup := types.NewJID("789", types.GroupServer)
	message(firstGroup, author, "shared-id", "Author", &waE2E.Message{Conversation: proto.String(body)})
	message(secondGroup, secondAuthor, "shared-id", "Other Author", &waE2E.Message{ImageMessage: &waE2E.ImageMessage{}})
	message(secondGroup, author, "second", "Author", &waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String(media)}})
	message(types.NewJID("456", types.GroupServer), pn, "ignored", otherName, &waE2E.Message{Conversation: proto.String(body)})
	message(firstGroup, types.NewJID("3333", types.HiddenUserServer), "unresolved", "Unresolved", &waE2E.Message{Conversation: proto.String(body)})

	reaction := func(remoteJID, id string) *waE2E.Message {
		return &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{
			Key:  &waCommon.MessageKey{RemoteJID: proto.String(remoteJID), ID: proto.String(id)},
			Text: proto.String("😂"),
		}}
	}
	message(firstGroup, lid, "lid-reaction", "Reactor", reaction(firstGroup.String(), "shared-id"))
	pnDevice := pn
	pnDevice.Device = 2
	message(firstGroup, pnDevice, "pn-reaction", "Reactor", reaction(firstGroup.String(), "shared-id"))
	message(secondGroup, rosterLID, "roster-reaction", "Reactor", reaction("", "shared-id"))
	message(secondGroup, pnDevice, "cross-group-reaction", "Reactor", reaction(firstGroup.String(), "second"))
	message(secondGroup, secondAuthor, "second-reaction", "Other Author", reaction(secondGroup.String(), "second"))
	if got := listener.changeSeq.Load(); got != 6 {
		t.Fatalf("change sequence = %d, want 6 state changes", got)
	}

	snapshot, err := state.BuildSnapshot(ctx, at)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Participants) != 3 {
		t.Fatalf("expected three participants across groups, got %+v", snapshot.Participants)
	}
	authorKey := privacy.ParticipantKey(cfg.ParticipantSalt, author.String())
	secondAuthorKey := privacy.ParticipantKey(cfg.ParticipantSalt, secondAuthor.String())
	reactorKey := privacy.ParticipantKey(cfg.ParticipantSalt, pn.String())
	wantTotals := map[string]int64{authorKey: 2, secondAuthorKey: 1, reactorKey: 0}
	for _, participant := range snapshot.Participants {
		want, ok := wantTotals[participant.ParticipantKey]
		if !ok || participant.TodayReacts != want || participant.AllTimeReacts != want {
			t.Fatalf("unexpected participant: %+v", participant)
		}
	}
	wantTeasers := map[string]string{"priva...": authorKey, "hidde...": authorKey, "[photo]": secondAuthorKey}
	if len(snapshot.TopMessagesToday) != len(wantTeasers) {
		t.Fatalf("unexpected top messages: %+v", snapshot.TopMessagesToday)
	}
	for _, message := range snapshot.TopMessagesToday {
		if wantTeasers[message.Snippet] != message.AuthorKey || message.Reacts != 1 {
			t.Fatalf("unexpected top message: %+v", message)
		}
	}
	if err := state.Close(); err != nil {
		t.Fatal(err)
	}
	disk, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{body, media, otherName, author.User, pn.User, secondAuthor.User} {
		if bytes.Contains(disk, []byte(raw)) {
			t.Fatalf("raw input was persisted: %q", raw)
		}
	}
}

func TestOpenRejectsAnInvalidGroupAmongValidTargets(t *testing.T) {
	cfg := config.Config{TargetGroupJIDs: []string{"123@g.us", "123@s.whatsapp.net"}, DataDir: t.TempDir()}
	listener, err := Open(t.Context(), cfg)
	if err == nil {
		listener.Close()
		t.Fatal("accepted a non-group target JID")
	}
}

func TestMessageSnippetExtractsTextAndMediaTags(t *testing.T) {
	for _, tc := range []struct {
		message *waE2E.Message
		want    string
	}{
		{&waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String("hello world")}}, "hello..."},
		{&waE2E.Message{VideoMessage: &waE2E.VideoMessage{Caption: proto.String("i am going out")}}, "i am go..."},
		{&waE2E.Message{VideoMessage: &waE2E.VideoMessage{}}, "[video]"},
		{&waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{Caption: proto.String("notes from today")}}, "notes..."},
		{&waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{Caption: proto.String(" \n ")}}, "[file]"},
		{&waE2E.Message{StickerMessage: &waE2E.StickerMessage{}}, "[sticker]"},
		{&waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true)}}, "[voice]"},
		{&waE2E.Message{AudioMessage: &waE2E.AudioMessage{}}, "[audio]"},
		{&waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String("https://example.com")}}, ""},
	} {
		if got := messageSnippet(tc.message); got != tc.want {
			t.Errorf("messageSnippet(%v) = %q, want %q", tc.message, got, tc.want)
		}
	}
}

func TestSnapshotPushRetriesChangesAndSendsHeartbeatAndNewDate(t *testing.T) {
	var state snapshotPushState
	var calls int
	var pushErr error
	push := func(context.Context) error {
		calls++
		return pushErr
	}
	const date = "2026-12-04"
	check := func(at time.Time, seq uint64, dateKey string, wantCalls int) {
		t.Helper()
		if err := state.pushIfDue(t.Context(), at, seq, dateKey, push); err != pushErr || calls != wantCalls {
			t.Fatalf("seq=%d date=%s: got %d calls and %v, want %d calls and %v", seq, dateKey, calls, err, wantCalls, pushErr)
		}
	}
	check(time.Now(), 0, date, 1)
	initial := state.lastPushAt
	check(initial.Add(time.Second), 0, date, 1)
	pushErr = errors.New("temporary ingest failure")
	check(initial.Add(2*time.Second), 1, date, 2)
	if state.lastPushedSeq != 0 || state.lastPushAt != initial || state.lastDateKey != date {
		t.Fatal("failed push advanced successful push state")
	}
	pushErr = nil
	check(initial.Add(3*time.Second), 1, date, 3)
	check(state.lastPushAt.Add(59*time.Second), 1, date, 3)
	check(state.lastPushAt.Add(60*time.Second), 1, date, 4)
	check(state.lastPushAt.Add(time.Second), 1, "2026-12-05", 5)
	check(state.lastPushAt.Add(time.Second), 1, "2026-12-05", 5)
}

func TestApplyRostersSeedsMembersSkippingOwnDeviceAndHandlesPushNameEvents(t *testing.T) {
	privacy.SilenceSignalLogger()
	ctx := t.Context()
	cfg := config.Config{TargetGroupJIDs: []string{"123@g.us", "789@g.us"}, DataDir: t.TempDir(), ParticipantSalt: "test-salt"}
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

	ownPN := types.NewJID("4915228663060", types.DefaultUserServer)
	saveFixtureDevice(t, listener.cli.Store, ownPN, types.NewJID("9001", types.HiddenUserServer))

	memberA := types.NewJID("201001111111", types.DefaultUserServer)
	memberALID := types.NewJID("1111", types.HiddenUserServer)
	memberB := types.NewJID("201002222222", types.DefaultUserServer)
	at := time.Date(2026, 12, 9, 20, 0, 0, 0, time.UTC)

	rosters := map[types.JID]rosterSnapshot{
		types.NewJID("123", types.GroupServer): rosterFromParticipants([]types.GroupParticipant{
			{JID: ownPN},
			{JID: memberALID, PhoneNumber: memberA},
		}),
		types.NewJID("789", types.GroupServer): rosterFromParticipants([]types.GroupParticipant{
			{JID: memberA},
			{JID: memberB},
		}),
	}
	listener.applyRosters(ctx, state, rosters, at)
	if got := listener.changeSeq.Load(); got != 1 {
		t.Fatalf("expected 1 change after seeding roster, got %d", got)
	}
	// Repeating the same roster must not bump changeSeq.
	listener.applyRosters(ctx, state, rosters, at.Add(time.Minute))
	if got := listener.changeSeq.Load(); got != 1 {
		t.Fatalf("idempotent roster refresh bumped changeSeq to %d", got)
	}
	if err := listener.applyPushName(ctx, state, &events.PushName{
		JID:         memberALID,
		NewPushName: "Rubius",
	}); err != nil {
		t.Fatal(err)
	}
	if got := listener.changeSeq.Load(); got != 2 {
		t.Fatalf("expected pushname event to bump changeSeq to 2, got %d", got)
	}

	snapshot, err := state.BuildSnapshot(ctx, at.Add(2*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	keyA := privacy.ParticipantKey(cfg.ParticipantSalt, memberA.String())
	keyB := privacy.ParticipantKey(cfg.ParticipantSalt, memberB.String())
	got := map[string]string{}
	for _, row := range snapshot.Participants {
		got[row.ParticipantKey] = row.PushNameHint
	}
	if len(got) != 2 || got[keyA] != "Rubius" || got[keyB] != "" {
		t.Fatalf("unexpected seeded participants: %+v", got)
	}
}
