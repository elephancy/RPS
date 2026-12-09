package wa

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/mdp/qrterminal/v3"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	waStore "go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"

	"github.com/elephancy/rps/collector/internal/config"
	"github.com/elephancy/rps/collector/internal/privacy"
	"github.com/elephancy/rps/collector/internal/store"
)

var groupJIDPattern = regexp.MustCompile(`^[0-9]+(?:-[0-9]+)?@g\.us$`)

type Listener struct {
	cli       *whatsmeow.Client
	container *sqlstore.Container
	targets   map[types.JID]struct{}
	salt      string
	changeSeq atomic.Uint64
	rosterMu  sync.RWMutex
	rosterPNs map[types.JID]types.JID
}

func Open(ctx context.Context, cfg config.Config) (*Listener, error) {
	targets := make(map[types.JID]struct{}, len(cfg.TargetGroupJIDs))
	secretTargets := make(map[string]struct{}, len(cfg.TargetGroupJIDs))
	for _, group := range cfg.TargetGroupJIDs {
		if !groupJIDPattern.MatchString(group) {
			return nil, errors.New("WA_TARGET_GROUP_JIDS and WA_TARGET_GROUP_JID must contain group JIDs ending in @g.us")
		}
		target, err := types.ParseJID(group)
		if err != nil {
			return nil, errors.New("could not parse a configured group JID")
		}
		targets[target] = struct{}{}
		secretTargets[target.String()] = struct{}{}
	}

	db, err := store.OpenSQLite(filepath.Join(cfg.DataDir, "whatsapp-session.sqlite"))
	if err != nil {
		return nil, errors.New("could not open WhatsApp session database")
	}
	container := sqlstore.NewWithDB(db, "sqlite3", waLog.Noop)
	if err := container.Upgrade(ctx); err != nil {
		container.Close()
		return nil, errors.New("could not initialize WhatsApp session database")
	}
	deviceStore, err := container.GetFirstDevice(ctx)
	if err != nil {
		container.Close()
		return nil, errors.New("could not load WhatsApp session")
	}
	scoped := &scopedDeviceContainer{
		DeviceContainer: container,
		groupJIDs:       secretTargets,
		lids:            newMemoryLIDs(),
	}
	scoped.harden(deviceStore)

	cli := whatsmeow.NewClient(deviceStore, waLog.Noop)
	cli.BackgroundEventCtx = ctx
	cli.AppStateDebugLogs = false
	cli.EnableDecryptedEventBuffer = false
	cli.AutomaticMessageRerequestFromPhone = false
	cli.ManualHistorySyncDownload = cfg.ManualHistorySync
	if cfg.ProxyURL == "" {
		cli.SetProxy(nil)
	} else if err := cli.SetProxyAddress(cfg.ProxyURL); err != nil {
		container.Close()
		return nil, errors.New("WA_PROXY_URL is invalid or unsupported")
	}
	return &Listener{cli: cli, container: container, targets: targets, salt: cfg.ParticipantSalt}, nil
}

func (l *Listener) Close() error {
	l.cli.Disconnect()
	return l.container.Close()
}

type scopedDeviceContainer struct {
	waStore.DeviceContainer
	groupJIDs map[string]struct{}
	lids      *memoryLIDs
}

func (c *scopedDeviceContainer) harden(deviceStore *waStore.Device) {
	deviceStore.Container = c
	deviceStore.Contacts = &waStore.NoopStore{}
	deviceStore.ChatSettings = &waStore.NoopStore{}
	deviceStore.PrivacyTokens = &waStore.NoopStore{}
	deviceStore.EventBuffer = &waStore.NoopStore{}
	deviceStore.LIDs = c.lids
	secrets := deviceStore.MsgSecrets
	if secrets == nil {
		secrets = &waStore.NoopStore{}
	}
	deviceStore.MsgSecrets = &privacy.ScopedMsgSecretStore{Store: secrets, LIDs: c.lids, TargetGroupJIDs: c.groupJIDs}
}

func (c *scopedDeviceContainer) PutDevice(ctx context.Context, device *waStore.Device) error {
	firstSave := !device.Initialized
	err := c.DeviceContainer.PutDevice(ctx, device)
	// SQLStore installs fresh sub-stores during the first successful pairing save.
	if firstSave && device.Initialized {
		c.harden(device)
	}
	return err
}

func (l *Listener) connect(ctx context.Context, phone string, terminal io.Writer) error {
	if l.cli.Store.ID == nil {
		if err := l.pair(ctx, phone, terminal); err != nil {
			return err
		}
	} else if err := l.cli.ConnectContext(ctx); err != nil {
		return errors.New("could not connect to WhatsApp")
	}
	for range 30 {
		if l.cli.WaitForConnection(time.Second) {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// WaitForConnection can return immediately after a permanent disconnect.
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return errors.New("WhatsApp login did not become ready")
}

func (l *Listener) pair(ctx context.Context, phone string, terminal io.Writer) error {
	pairCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	qr, err := l.cli.GetQRChannel(pairCtx)
	if err != nil {
		return errors.New("could not start WhatsApp pairing")
	}
	if err := l.cli.ConnectContext(ctx); err != nil {
		return errors.New("could not connect for WhatsApp pairing")
	}
	sentCode := false
	for {
		select {
		case <-pairCtx.Done():
			return errors.New("WhatsApp pairing timed out or was canceled")
		case event, open := <-qr:
			if !open {
				return errors.New("WhatsApp pairing ended before completion")
			}
			switch event.Event {
			case whatsmeow.QRChannelEventCode:
				if phone == "" {
					fmt.Fprintln(terminal, "Scan with WhatsApp Linked Devices.")
					qrterminal.GenerateWithConfig(event.Code, qrterminal.Config{
						Level: qrterminal.L, Writer: terminal, HalfBlocks: true, QuietZone: 2,
					})
				} else if !sentCode {
					code, err := l.cli.PairPhone(pairCtx, phone, false, whatsmeow.PairClientChrome, "Chrome (Windows)")
					if err != nil {
						return errors.New("could not obtain a WhatsApp pairing code")
					}
					fmt.Fprintln(terminal, "Enter this code in WhatsApp Linked Devices:", code)
					sentCode = true
				}
			case whatsmeow.QRChannelSuccess.Event:
				return nil
			default:
				return errors.New("WhatsApp pairing failed")
			}
		}
	}
}

func (l *Listener) ListGroups(ctx context.Context, phone string, terminal io.Writer) error {
	if err := l.connect(ctx, phone, terminal); err != nil {
		return err
	}
	queryCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	groups, err := l.cli.GetJoinedGroups(queryCtx)
	if err != nil {
		return errors.New("could not list joined WhatsApp groups")
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].Name == groups[j].Name {
			return groups[i].JID.String() < groups[j].JID.String()
		}
		return groups[i].Name < groups[j].Name
	})
	for _, group := range groups {
		if group.JID.Server != types.GroupServer {
			continue
		}
		name := privacy.PushNameHint(group.Name)
		if name == "" {
			name = "(unnamed group)"
		}
		fmt.Fprintf(terminal, "%s\t%s\n", name, group.JID)
	}
	return nil
}

func (l *Listener) Run(ctx context.Context, phone string, terminal io.Writer, state *store.ReactionsStore, interval time.Duration, push func(context.Context) error) error {
	cairo, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return err
	}
	failed := make(chan error, 1)
	refresh := make(chan struct{}, 1)
	requestRefresh := func() {
		select {
		case refresh <- struct{}{}:
		default:
		}
	}
	notify := func(err error) {
		select {
		case failed <- err:
		default:
		}
	}
	handler := l.cli.AddEventHandler(func(event any) {
		switch event := event.(type) {
		case *events.Message:
			if err := l.applyMessage(ctx, state, event); err != nil && ctx.Err() == nil {
				notify(errors.New("could not update reaction state"))
			}
		case *events.PushName:
			if err := l.applyPushName(ctx, state, event); err != nil && ctx.Err() == nil {
				notify(errors.New("could not update reaction state"))
			}
		case events.PermanentDisconnect:
			notify(errors.New("WhatsApp disconnected permanently"))
		case *events.Connected:
			requestRefresh()
		}
	})
	defer l.cli.RemoveEventHandler(handler)
	if err := l.connect(ctx, phone, terminal); err != nil {
		return err
	}
	fmt.Fprintln(terminal, "Collecting reactions from the configured groups.")
	requestRefresh()
	rosterCtx, cancelRoster := context.WithCancel(ctx)
	rosterDone := make(chan struct{})
	go func() {
		defer close(rosterDone)
		l.runRosterRefresh(rosterCtx, state, refresh)
	}()
	defer func() {
		cancelRoster()
		<-rosterDone
	}()

	ticks := time.NewTicker(interval)
	defer ticks.Stop()
	var pushState snapshotPushState
	pushIfDue := func() {
		now := time.Now()
		if err := pushState.pushIfDue(ctx, now, l.changeSeq.Load(), now.In(cairo).Format(time.DateOnly), push); err != nil && ctx.Err() == nil {
			fmt.Fprintln(terminal, err)
		}
	}
	pushIfDue()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-failed:
			return err
		case <-ticks.C:
			pushIfDue()
		}
	}
}

type snapshotPushState struct {
	lastPushedSeq uint64
	lastPushAt    time.Time
	lastDateKey   string
}

func (s *snapshotPushState) pushIfDue(ctx context.Context, now time.Time, seq uint64, dateKey string, push func(context.Context) error) error {
	if seq == s.lastPushedSeq && now.Sub(s.lastPushAt) < 60*time.Second && dateKey == s.lastDateKey {
		return nil
	}
	if err := push(ctx); err != nil {
		return err
	}
	// A change during the push remains pending on the next tick.
	s.lastPushedSeq, s.lastPushAt, s.lastDateKey = seq, time.Now(), dateKey
	return nil
}

func (l *Listener) runRosterRefresh(ctx context.Context, state *store.ReactionsStore, refresh <-chan struct{}) {
	rosterTicks := time.NewTicker(30 * time.Minute)
	defer rosterTicks.Stop()
	rosters := make(map[types.JID]rosterSnapshot, len(l.targets))
	for {
		select {
		case <-ctx.Done():
			return
		case <-refresh:
		case <-rosterTicks.C:
			if !l.cli.IsConnected() {
				continue
			}
		}
		l.refreshRoster(ctx, state, rosters)
	}
}

type rosterSnapshot struct {
	pns     map[types.JID]types.JID
	members map[types.JID]struct{}
}

func (l *Listener) refreshRoster(ctx context.Context, state *store.ReactionsStore, rosters map[types.JID]rosterSnapshot) {
	for target := range l.targets {
		queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		info, err := l.cli.GetGroupInfo(queryCtx, target)
		cancel()
		if err == nil {
			rosters[target] = rosterFromParticipants(info.Participants)
		}
	}
	l.applyRosters(ctx, state, rosters, time.Now())
}

func (l *Listener) applyRosters(ctx context.Context, state *store.ReactionsStore, rosters map[types.JID]rosterSnapshot, at time.Time) {
	pns := make(map[types.JID]types.JID)
	members := make(map[types.JID]struct{})
	for _, roster := range rosters {
		maps.Copy(pns, roster.pns)
		maps.Copy(members, roster.members)
	}
	l.rosterMu.Lock()
	l.rosterPNs = pns
	l.rosterMu.Unlock()

	if state == nil || len(members) == 0 {
		return
	}
	var ownPN types.JID
	if l.cli != nil && l.cli.Store != nil && l.cli.Store.ID != nil {
		ownPN = l.cli.Store.ID.ToNonAD()
	}
	seeded := make([]store.Participant, 0, len(members))
	for member := range members {
		if !ownPN.IsEmpty() && member == ownPN {
			continue
		}
		seeded = append(seeded, store.Participant{Key: privacy.ParticipantKey(l.salt, member.String())})
	}
	if changed, err := state.EnsureParticipants(ctx, seeded, at); err == nil && changed {
		l.changeSeq.Add(1)
	}
}

func rosterFromParticipants(participants []types.GroupParticipant) rosterSnapshot {
	snap := rosterSnapshot{
		pns:     make(map[types.JID]types.JID, len(participants)),
		members: make(map[types.JID]struct{}, len(participants)),
	}
	for _, member := range participants {
		lid, pn := member.LID, member.PhoneNumber
		switch member.JID.Server {
		case types.HiddenUserServer:
			if lid.IsEmpty() {
				lid = member.JID
			}
		case types.DefaultUserServer:
			if pn.IsEmpty() {
				pn = member.JID
			}
		}
		if pn.Server == types.DefaultUserServer && pn.User != "" {
			canonical := pn.ToNonAD()
			snap.members[canonical] = struct{}{}
			if lid.Server == types.HiddenUserServer && lid.User != "" {
				snap.pns[lid.ToNonAD()] = canonical
			}
		}
	}
	return snap
}

func (l *Listener) applyPushName(ctx context.Context, state *store.ReactionsStore, event *events.PushName) error {
	if state == nil || event == nil || strings.TrimSpace(event.NewPushName) == "" {
		return nil
	}
	sender := l.canonicalSender(ctx, event.JID, event.JIDAlt)
	if sender.IsEmpty() {
		return nil
	}
	at := time.Now()
	if event.Message != nil && !event.Message.Timestamp.IsZero() {
		at = event.Message.Timestamp
	}
	changed, err := state.UpdatePushName(ctx, store.Participant{
		Key:  privacy.ParticipantKey(l.salt, sender.String()),
		Hint: event.NewPushName,
	}, at)
	if err == nil && changed {
		l.changeSeq.Add(1)
	}
	return err
}

func (l *Listener) canonicalSender(ctx context.Context, sender, alt types.JID) types.JID {
	sender = sender.ToNonAD()
	if sender.Server == types.DefaultUserServer && sender.User != "" {
		return sender
	}
	if sender.Server != types.HiddenUserServer || sender.User == "" {
		return types.EmptyJID
	}
	if alt.Server == types.DefaultUserServer && alt.User != "" {
		return alt.ToNonAD()
	}
	l.rosterMu.RLock()
	pn := l.rosterPNs[sender]
	l.rosterMu.RUnlock()
	if !pn.IsEmpty() {
		return pn
	}
	pn, err := l.cli.Store.LIDs.GetPNForLID(ctx, sender)
	if err != nil || pn.Server != types.DefaultUserServer || pn.User == "" {
		return types.EmptyJID
	}
	return pn.ToNonAD()
}

func (l *Listener) applyMessage(ctx context.Context, state *store.ReactionsStore, event *events.Message) error {
	if _, target := l.targets[event.Info.Chat]; !target {
		return nil
	}
	if event.Message == nil || event.Info.ID == "" || event.Info.Timestamp.IsZero() {
		return nil
	}
	sender := l.canonicalSender(ctx, event.Info.Sender, event.Info.SenderAlt)
	if sender.IsEmpty() {
		return nil
	}
	participant := store.Participant{
		Key:  privacy.ParticipantKey(l.salt, sender.String()),
		Hint: event.Info.PushName,
	}
	chatJID := event.Info.Chat.String()
	reaction, encrypted := event.Message.GetReactionMessage(), event.Message.GetEncReactionMessage()
	var changed bool
	var err error
	if reaction != nil || encrypted != nil {
		key := reaction.GetKey()
		if reaction == nil {
			key = encrypted.GetTargetMessageKey()
		}
		if key.GetID() == "" || (key.GetRemoteJID() != "" && key.GetRemoteJID() != chatJID) {
			return nil
		}
		if reaction == nil {
			reaction, err = l.cli.DecryptReaction(ctx, event)
			if err != nil || reaction == nil {
				return nil
			}
		}
		changed, err = state.ApplyReaction(ctx, chatJID, key.GetID(), participant, reaction.GetText(), event.Info.Timestamp)
	} else {
		if event.Message.GetProtocolMessage() != nil || event.Message.GetPollUpdateMessage() != nil {
			return nil
		}
		changed, err = state.RecordMessage(ctx, chatJID, event.Info.ID, participant, event.Info.Timestamp, messageSnippet(event.Message))
	}
	if err == nil && changed {
		l.changeSeq.Add(1)
	}
	return err
}

func messageSnippet(message *waE2E.Message) string {
	for _, text := range []string{
		message.GetConversation(),
		message.GetExtendedTextMessage().GetText(),
		message.GetImageMessage().GetCaption(),
		message.GetVideoMessage().GetCaption(),
		message.GetDocumentMessage().GetCaption(),
	} {
		if strings.TrimSpace(text) != "" {
			return privacy.MessageTeaser(text)
		}
	}
	switch {
	case message.GetImageMessage() != nil:
		return "[photo]"
	case message.GetVideoMessage() != nil:
		return "[video]"
	case message.GetStickerMessage() != nil:
		return "[sticker]"
	case message.GetAudioMessage().GetPTT():
		return "[voice]"
	case message.GetAudioMessage() != nil:
		return "[audio]"
	case message.GetDocumentMessage() != nil:
		return "[file]"
	default:
		return ""
	}
}

// Keep the library's account-wide LID cache in RAM. The session database retains
// the cryptographic protocol state required to receive WhatsApp traffic.
type memoryLIDs struct {
	mu      sync.RWMutex
	pnByLID map[string]string
	lidByPN map[string]string
}

func newMemoryLIDs() *memoryLIDs {
	return &memoryLIDs{pnByLID: make(map[string]string), lidByPN: make(map[string]string)}
}

func (m *memoryLIDs) PutManyLIDMappings(_ context.Context, mappings []waStore.LIDMapping) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, pair := range mappings {
		if pair.LID.Server != types.HiddenUserServer || pair.PN.Server != types.DefaultUserServer || pair.LID.User == "" || pair.PN.User == "" {
			continue
		}
		delete(m.lidByPN, m.pnByLID[pair.LID.User])
		delete(m.pnByLID, m.lidByPN[pair.PN.User])
		m.pnByLID[pair.LID.User] = pair.PN.User
		m.lidByPN[pair.PN.User] = pair.LID.User
	}
	return nil
}

func (m *memoryLIDs) PutLIDMapping(ctx context.Context, lid, pn types.JID) error {
	return m.PutManyLIDMappings(ctx, []waStore.LIDMapping{{LID: lid, PN: pn}})
}

func (m *memoryLIDs) GetPNForLID(_ context.Context, lid types.JID) (types.JID, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return mappedJID(lid, m.pnByLID, types.HiddenUserServer, types.DefaultUserServer), nil
}

func (m *memoryLIDs) GetLIDForPN(_ context.Context, pn types.JID) (types.JID, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return mappedJID(pn, m.lidByPN, types.DefaultUserServer, types.HiddenUserServer), nil
}

func (m *memoryLIDs) GetManyLIDsForPNs(_ context.Context, pns []types.JID) (map[types.JID]types.JID, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	result := make(map[types.JID]types.JID, len(pns))
	for _, pn := range pns {
		if lid := mappedJID(pn, m.lidByPN, types.DefaultUserServer, types.HiddenUserServer); !lid.IsEmpty() {
			result[pn] = lid
		}
	}
	return result, nil
}

func mappedJID(source types.JID, mappings map[string]string, from, to string) types.JID {
	if user := mappings[source.User]; source.Server == from && user != "" {
		return types.JID{User: user, Server: to, Device: source.Device}
	}
	return types.EmptyJID
}
