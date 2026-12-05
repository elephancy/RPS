# WhatsApp reaction collector

`wa-reactions` is a linked WhatsApp device that collects reaction counts for one group and pushes snapshots to the RPS backend. The module uses pure-Go SQLite and builds with Go 1.27.4 and CGO disabled.

## Run locally

From `collector/`, build the collector and create a local config file.

```powershell
$env:CGO_ENABLED = '0'
go build -mod=vendor -o wa-reactions.exe ./cmd/wa-reactions
Copy-Item .env.example .env
.\wa-reactions.exe --list-groups
```

In group discovery, select **Linked devices** in WhatsApp and scan the terminal QR code if the session needs pairing. To pair with the eight-character code, pass `--pair-phone` followed by your international phone number. The terminal prints the pairing code. Save the selected `@g.us` JID as `WA_TARGET_GROUP_JID` in `.env`, then run `.\wa-reactions.exe` for live collection. Group discovery requires only the WhatsApp session settings and exits after printing the groups; it can also pair on its first run.

Set `RPS_API_URL` to the backend origin and `REACT_INGEST_SECRET` to the same value configured on that backend. Use a separate, stable random value for `PARTICIPANT_KEY_SALT`. Environment variables take precedence over `.env`. Snapshots are sent every 60 seconds by default. Change the interval with `PUSH_INTERVAL_SECONDS`. Remote ingest uses HTTPS. `WA_PROXY_URL` configures only the WhatsApp connection. `WA_MANUAL_HISTORY_SYNC` defaults to `true`, which disables automatic WhatsApp CDN history downloads.

Use a private `DATA_DIR` for the session and state. On Windows, restrict directory access with filesystem permissions. The session database contains linked-device credentials and the protocol state needed by whatsmeow, including peer session identifiers and target-group message secrets for encrypted reactions. The reaction database contains hashed message IDs, pseudonymous participant keys, sanitized name hints and timestamps. Its filename is derived from the target group and salt. Keep the salt stable to preserve the participant keys used by RPS.

## Counting and privacy

Every active message/reactor pair gives one reaction to the message author. A different emoji replaces the active reaction, and removal deletes it. A reaction received before its target message contributes once the message is observed. Only target-group messages seen by the collector supply authors, so reactions to messages that predate collection may remain unattributed. The daily count uses the active reaction's timestamp in `Africa/Cairo`. The all-time count includes active reactions across dates.

The collector filters by the group JID before inspecting event payloads. It discards message text and media, suppresses protocol logs, and keeps WhatsApp's LID mapping cache in memory. A target-group LID is resolved to the same non-device phone-number JID used for a PN event before either becomes a pseudonymous key. Events with an unresolved LID or an encrypted reaction whose secret is unavailable are skipped. The collector suppresses phone-number-shaped name hints and sends only snapshot timestamps, pseudonymous participant keys, name hints and counts.

## Simulate

Set `RPS_API_URL` to a loopback address for a local RPS backend, and configure the local signing secret and participant salt. Run:

```powershell
.\wa-reactions.exe --simulate
```

The simulator seeds eight fictional participants and their messages in an in-memory SQLite database. It verifies that 250 add/remove cycles leave the totals unchanged and one final active reaction increases the author's total by one. It posts the resulting signed snapshot to the local backend. The command needs no WhatsApp session or target group. Run it against a disposable local RPS database because it writes demo participants via the normal ingest route.

## Verify and build a sidecar

```powershell
go test -mod=vendor ./...
go vet -mod=vendor ./...
docker build -t rps-wa-reactions .
```

Refresh checked-in dependencies with `go mod tidy` followed by `go mod vendor` after changing module pins. The container runs as UID/GID `65532`. Pass configuration as environment variables and mount a writable private volume at `/data` with that ownership to use a read-only root filesystem. Invoke `--list-groups` or live pairing with an interactive terminal when linking a new session.
