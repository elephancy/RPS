package wa

import (
	"context"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"sort"
	"sync"
	"time"

	"github.com/mdp/qrterminal/v3"
	"go.mau.fi/whatsmeow"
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
	target    types.JID
	salt      string
	rosterMu  sync.RWMutex
	rosterPNs map[types.JID]types.JID
}

func Open(ctx context.Context, cfg config.Config) (*Listener, error) {
	var target types.JID
	if cfg.TargetGroupJID != "" {
		if !groupJIDPattern.MatchString(cfg.TargetGroupJID) {
			return nil, errors.New("WA_TARGET_GROUP_JID must be a group JID ending in @g.us")
		}
		var err error
		target, err = types.ParseJID(cfg.TargetGroupJID)
		if err != nil {
			return nil, errors.New("could not parse WA_TARGET_GROUP_JID")
		}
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
		groupJID:        cfg.TargetGroupJID,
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
	return &Listener{cli: cli, container: container, target: target, salt: cfg.ParticipantSalt}, nil
}

func (l *Listener) Close() error {
	l.cli.Disconnect()
	return l.container.Close()
}

type scopedDeviceContainer struct {
	waStore.DeviceContainer
	groupJID string
	lids     *memoryLIDs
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
	deviceStore.MsgSecrets = &privacy.ScopedMsgSecretStore{Store: secrets, LIDs: c.lids, TargetGroupJID: c.groupJID}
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
	failed := make(chan error, 1)
	refresh := make(chan struct{}, 1)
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
		case events.PermanentDisconnect:
			notify(errors.New("WhatsApp disconnected permanently"))
		case *events.Connected:
			select {
			case refresh <- struct{}{}:
			default:
			}
		}
	})
	defer l.cli.RemoveEventHandler(handler)
	if err := l.connect(ctx, phone, terminal); err != nil {
		return err
	}
	fmt.Fprintln(terminal, "Collecting reactions from the configured group.")
	ticks := time.NewTicker(interval)
	defer ticks.Stop()
	rosterTicks := time.NewTicker(5 * time.Minute)
	defer rosterTicks.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-failed:
			return err
		case <-refresh:
			l.refreshRoster(ctx)
		case <-rosterTicks.C:
			if l.cli.IsConnected() {
				l.refreshRoster(ctx)
			}
		case <-ticks.C:
			if err := push(ctx); err != nil && ctx.Err() == nil {
				fmt.Fprintln(terminal, err)
			}
		}
	}
}

func (l *Listener) refreshRoster(ctx context.Context) {
	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	info, err := l.cli.GetGroupInfo(queryCtx, l.target)
	if err != nil {
		return
	}
	pns := make(map[types.JID]types.JID, len(info.Participants))
	for _, member := range info.Participants {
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
		if lid.Server == types.HiddenUserServer && lid.User != "" && pn.Server == types.DefaultUserServer && pn.User != "" {
			pns[lid.ToNonAD()] = pn.ToNonAD()
		}
	}
	l.rosterMu.Lock()
	l.rosterPNs = pns
	l.rosterMu.Unlock()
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
	if event.Info.Chat != l.target {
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
	reaction := event.Message.GetReactionMessage()
	key := reaction.GetKey()
	if encrypted := event.Message.GetEncReactionMessage(); reaction == nil && encrypted != nil {
		key = encrypted.GetTargetMessageKey()
		var err error
		reaction, err = l.cli.DecryptReaction(ctx, event)
		if err != nil || reaction == nil {
			return nil
		}
	}
	if reaction != nil {
		if key.GetID() == "" || (key.GetRemoteJID() != "" && key.GetRemoteJID() != l.target.String()) {
			return nil
		}
		return state.ApplyReaction(ctx, key.GetID(), participant, reaction.GetText(), event.Info.Timestamp)
	}
	if event.Message.GetProtocolMessage() != nil || event.Message.GetPollUpdateMessage() != nil {
		return nil
	}
	return state.RecordMessage(ctx, event.Info.ID, participant, event.Info.Timestamp)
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
