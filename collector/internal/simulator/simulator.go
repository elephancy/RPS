package simulator

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/elephancy/rps/collector/internal/ingest"
	"github.com/elephancy/rps/collector/internal/privacy"
	"github.com/elephancy/rps/collector/internal/store"
)

func Run(ctx context.Context, client *ingest.Client, salt string) error {
	state, err := store.Open(ctx, ":memory:")
	if err != nil {
		return err
	}
	defer state.Close()

	names := []string{"Mina", "Aya", "Karim", "Nour", "Salma", "Omar", "Lina", "Youssef"}
	participants := make([]store.Participant, len(names))
	for i, name := range names {
		participants[i] = store.Participant{
			Key:  privacy.ParticipantKey(salt, fmt.Sprintf("rps-simulator-%d", i)),
			Hint: name,
		}
	}
	now := time.Now()
	emojis := []string{"👍", "😂", "🔥", "❤️", "👀"}
	chats := []string{"100@g.us", "200@g.us"}
	messages := []string{"Good morning", "Game night", "Coffee break", "Great news", "Hello everyone", "Movie time", "Lunch plans", "Well played"}
	for round := 0; round < 3; round++ {
		for i, author := range participants {
			chat := chats[i%len(chats)]
			messageID := fmt.Sprintf("demo-%d-%d", round, i/len(chats))
			sentAt := now.Add(-time.Duration(3-round) * time.Minute)
			if _, err := state.RecordMessage(ctx, chat, messageID, author, sentAt, privacy.MessageTeaser(messages[i])); err != nil {
				return err
			}
			for j := 1; j <= (i+round)%5+1; j++ {
				reactor := participants[(i+j)%len(participants)]
				if _, err := state.ApplyReaction(ctx, chat, messageID, reactor, emojis[(i+j)%len(emojis)], sentAt.Add(time.Duration(j)*time.Second)); err != nil {
					return err
				}
			}
		}
	}

	const toggleID = "demo-spam-toggle"
	toggleChat := chats[0]
	author, reactor := participants[0], participants[1]
	if _, err := state.RecordMessage(ctx, toggleChat, toggleID, author, now, "[photo]"); err != nil {
		return err
	}
	before, err := state.BuildSnapshot(ctx, now)
	if err != nil {
		return err
	}
	for range 250 {
		if _, err := state.ApplyReaction(ctx, toggleChat, toggleID, reactor, "🔥", now); err != nil {
			return err
		}
		if _, err := state.ApplyReaction(ctx, toggleChat, toggleID, reactor, "", now); err != nil {
			return err
		}
	}
	removed, err := state.BuildSnapshot(ctx, now)
	if err != nil {
		return err
	}
	if _, err := state.ApplyReaction(ctx, toggleChat, toggleID, reactor, "👍", now); err != nil {
		return err
	}
	if _, err := state.ApplyReaction(ctx, toggleChat, toggleID, reactor, "😂", now); err != nil {
		return err
	}
	active, err := state.BuildSnapshot(ctx, now)
	if err != nil {
		return err
	}
	if len(before.Participants) != len(names) || len(removed.Participants) != len(names) || len(active.Participants) != len(names) {
		return errors.New("simulation participant count did not match fixtures")
	}
	for i, base := range before.Participants {
		expected := base
		if expected.ParticipantKey == author.Key {
			expected.TodayReacts++
			expected.AllTimeReacts++
		}
		if removed.Participants[i] != base || active.Participants[i] != expected {
			return errors.New("reaction toggle simulation did not produce the expected totals")
		}
	}
	return client.Push(ctx, active)
}
