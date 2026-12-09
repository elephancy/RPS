package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/elephancy/rps/collector/internal/config"
	"github.com/elephancy/rps/collector/internal/ingest"
	"github.com/elephancy/rps/collector/internal/privacy"
	"github.com/elephancy/rps/collector/internal/simulator"
	"github.com/elephancy/rps/collector/internal/store"
	"github.com/elephancy/rps/collector/internal/wa"
)

func main() {
	privacy.SilenceSignalLogger()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil && ctx.Err() == nil && !errors.Is(err, flag.ErrHelp) {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("wa-reactions", flag.ContinueOnError)
	list := flags.Bool("list-groups", false, "show joined WhatsApp groups and exit")
	simulate := flags.Bool("simulate", false, "send a fake reaction snapshot to a loopback RPS backend")
	phone := flags.String("pair-phone", "", "international phone number for code pairing")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || (*simulate && (*list || *phone != "")) {
		return errors.New("use --simulate by itself, or choose live mode or --list-groups with optional --pair-phone")
	}

	mode := config.Live
	if *list {
		mode = config.ListGroups
	} else if *simulate {
		mode = config.Simulate
	}
	cfg, err := config.Load(mode)
	if err != nil {
		return err
	}
	if mode == config.ListGroups {
		listener, err := openListener(ctx, cfg)
		if err != nil {
			return err
		}
		defer listener.Close()
		return listener.ListGroups(ctx, *phone, os.Stdout)
	}

	client, err := ingest.New(cfg.APIURL, cfg.IngestSecret, mode == config.Simulate)
	if err != nil {
		return err
	}
	if mode == config.Simulate {
		if err := simulator.Run(ctx, client, cfg.ParticipantSalt); err != nil {
			return err
		}
		fmt.Println("Sent 8 demo participants after verifying 250 reaction toggles and a net increase of 1.")
		return nil
	}

	listener, err := openListener(ctx, cfg)
	if err != nil {
		return err
	}
	defer listener.Close()
	sortedJIDs := slices.Clone(cfg.TargetGroupJIDs)
	slices.Sort(sortedJIDs)
	scope := privacy.ParticipantKey(cfg.ParticipantSalt, "reaction-state:"+strings.Join(sortedJIDs, ","))
	var legacyChatJID string
	if len(sortedJIDs) == 1 {
		legacyChatJID = sortedJIDs[0]
	}
	state, err := store.OpenWithLegacyChat(ctx, filepath.Join(cfg.DataDir, "reactions-"+scope+".sqlite"), legacyChatJID)
	if err != nil {
		return errors.New("could not initialize reaction database")
	}
	defer state.Close()
	return listener.Run(ctx, *phone, os.Stderr, state, cfg.PushInterval, func(ctx context.Context) error {
		snapshot, err := state.BuildSnapshot(ctx, time.Now())
		if err != nil {
			return errors.New("could not build reaction snapshot")
		}
		return client.Push(ctx, snapshot)
	})
}

func openListener(ctx context.Context, cfg config.Config) (*wa.Listener, error) {
	if err := os.MkdirAll(cfg.DataDir, 0700); err != nil {
		return nil, errors.New("could not create DATA_DIR")
	}
	return wa.Open(ctx, cfg)
}
