# WhatsApp reaction collector

`wa-reactions` is a linked WhatsApp device that collects reaction counts across configured groups and pushes snapshots to the RPS backend. The module uses pure-Go SQLite and builds with Go 1.27.4 and CGO disabled.

## Run locally

From `collector/`, build the collector and create a local config file.

```powershell
$env:CGO_ENABLED = '0'
go build -mod=vendor -o wa-reactions.exe ./cmd/wa-reactions
Copy-Item .env.example .env
.\wa-reactions.exe --list-groups
```

In group discovery, select **Linked devices** in WhatsApp and scan the terminal QR code if the session needs pairing. To pair with the eight-character code, pass `--pair-phone` followed by your international phone number. Save the selected `@g.us` JIDs as a comma-separated `WA_TARGET_GROUP_JIDS` value in `.env`, then run `.\wa-reactions.exe` for live collection. Live mode requires at least one valid group JID. The collector trims entries and removes duplicates. Existing configurations can use `WA_TARGET_GROUP_JID` when `WA_TARGET_GROUP_JIDS` is absent from both the environment and `.env`. Group discovery only needs the session settings and exits after printing the groups.

Set `RPS_API_URL` to the backend origin and `REACT_INGEST_SECRET` to the same value configured on that backend. Use a separate, stable random value for `PARTICIPANT_KEY_SALT`. Environment variables take precedence over `.env`. The collector pushes on startup, then checks once per second for state changes, Cairo midnight, or a 60-second heartbeat. Failed pushes retry on the next check. Change the check interval with `PUSH_INTERVAL_SECONDS`. Remote ingest uses HTTPS. `WA_PROXY_URL` configures only the WhatsApp connection. `WA_MANUAL_HISTORY_SYNC` defaults to `true`, which disables automatic WhatsApp CDN history downloads.

Use a private `DATA_DIR` for the session and state. On Windows, restrict directory access with filesystem permissions. The session database contains linked-device credentials and the protocol state needed by whatsmeow, including peer session identifiers and message secrets for encrypted reactions in configured groups. The reaction database contains scoped message hashes, pseudonymous participant keys, sanitized name hints, short teasers, and timestamps. Its filename is derived from the sorted target JIDs and salt. Reordering the JIDs uses the same database. Changing the set uses a separate database. A single-group upgrade keeps the existing database and totals. Older rows gain an empty teaser and move to scoped hashes as their message IDs are seen again. Keep the salt stable to preserve the participant keys used by RPS.

## Counting and privacy

Every active message/reactor pair gives one reaction to the message author. A different emoji replaces the active reaction, and removal deletes it. A reaction received before its target message contributes once the message is observed. Only target-group messages seen by the collector supply authors, so reactions to messages that predate collection may remain unattributed. Message IDs are scoped to their chat. Participants who appear in several groups share one key and their counts are combined. Daily counts use active reaction timestamps in `Africa/Cairo`. All-time counts include active reactions across dates.

The collector filters by the group JID before inspecting event payloads. It normalizes whitespace and removes URLs, phone numbers, and WhatsApp JIDs before keeping up to five non-space Unicode runes from text or captions. Longer teasers end in `...`. Text that starts with a URL, phone number, or JID gets no teaser. Media without text uses a fixed tag such as `[photo]` or `[voice]`. The collector discards full bodies, reaction content, and media. Each snapshot includes up to three messages with teasers and active reactions for the Cairo day, plus up to three across all dates. Both rank by reaction count, then newest message, then scoped message hash. Each entry includes the author's pseudonymous key, teaser, count, and the Cairo date the message was sent.

The collector suppresses protocol logs and phone-number-shaped name hints. It keeps WhatsApp's LID mappings in memory and refreshes the rosters for all configured groups on connection and every 30 minutes. It resolves a target-group LID to the same non-device phone-number JID used for a PN event before generating the pseudonymous key. Events with an unresolved LID or an encrypted reaction whose secret is unavailable are skipped.

## Simulate

Set `RPS_API_URL` to a loopback address for a local RPS backend, and configure the local signing secret and participant salt. Run:

```powershell
.\wa-reactions.exe --simulate
```

The simulator seeds eight fictional participants and messages with teasers across two groups in an in-memory SQLite database. It verifies that 250 add/remove cycles leave the totals unchanged and one final active reaction increases the author's total by one. It posts the resulting signed snapshot to the local backend. The command needs no WhatsApp session or target group. Run it against a disposable local RPS database because it writes demo participants via the normal ingest route.

## Verify and build a sidecar

```powershell
go test -mod=vendor ./...
go vet -mod=vendor ./...
docker build -t rps-wa-reactions .
```

Refresh checked-in dependencies with `go mod tidy` followed by `go mod vendor` after changing module pins. The container runs as UID/GID `65532`. Pass configuration as environment variables and mount a writable private volume at `/data` with that ownership to use a read-only root filesystem. Invoke `--list-groups` or live pairing with an interactive terminal when linking a new session.
