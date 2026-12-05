# RPS Platform Overhaul, WhatsApp All-Reactions System & Native Kotlin App Spec

**Date:** 2026-12-04
**Repo:** `d:\Stuff\Projects\Sites\RPS`
**Production API:** `https://rps.elfeel.me`
**Timezone Standard:** `Africa/Cairo` (all daily resets, reaction day boundaries, puzzles, store seeding, and midnight payouts)

---

## Global Constraints

1. **Preserve existing uncommitted work:** Keep the `.ico` avatar/logo updates (`default-avatar.ico`, `logo.ico`), `frontend/public/robots.txt`, and `README.md` link intact.
2. **Release contract compliance:** Never add direct-host SSH/deploy workflows or credentials. `npm run test:deployment`, `npm run lint`, `npm --prefix frontend run smoke:routes`, `npm --prefix frontend run build`, `npm --prefix backend test`, and `npm audit --audit-level=high` must all pass.
3. **Strict security & privacy for WhatsApp collector:** Zero message text, zero media, and zero raw phone numbers leave the collector. All five `whatsmeow` audit mitigations are mandatory.
4. **Admin tools stay web-only:** All staff admin views remain exclusively in the React web `AdminPanel`.
5. **Mobile 60fps budget:** No stacked `backdrop-filter: blur(20px+)` on scrolling cards or form inputs; animations use GPU-composited `transform`/`opacity` or `<canvas>`; honor `prefers-reduced-motion`.

---

## Phase 1: RPS Backend Standardization & Web Casino Remaster

### 1.1 Shared Timezone & Activity Feed Primitives
- `backend/utils/cairoTime.js`:
  - `getCairoDateKey(date = new Date()) -> "YYYY-MM-DD"` (using `Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' })`)
  - `getPreviousCairoDateKey(dateKey) -> "YYYY-MM-DD"`
  - `getCairoHour(date = new Date()) -> 0..23`
  - `getNextCairoMidnightISO(date = new Date()) -> ISO string`
- `backend/models/ActivityFeed.js` & `backend/utils/recordActivity.js`:
  - Schema: `{ type: enum['big_win','reaction_crown','bet_opened','bet_settled','raid_win','market_move','bailout'], actor, isBot, title, detail, amount, multiplier, createdAt (TTL 7d) }`.
  - Helper `recordActivity(payload)` fails silently on DB error so gameplay never blocks.

### 1.2 All-Reactions Leaderboard, Daily Cairo Payouts & Simulator
- **Counting model:** Counts **all** WhatsApp reactions (not heart-only). One active reaction per `(messageHash, reactorKey)`; emoji changes update the row, unreacts (`""`) delete the row.
- **Models:**
  - `GroupReactionParticipant`: `{ participantKey (unique), pushNameHint, displayName, linkedUserId (ref User), linkedMemberSlug, visible (default true), todayDateKey, todayReacts, allTimeReacts, dailyTotals: Map<YYYY-MM-DD, Number>, lastSeenAt }`
  - `GroupReactionConfig` (singleton key `'default'`): `{ dailyPrizes: [2500, 1000, 500], tiePolicy: 'split' | 'full' (default 'split'), stockMomentumEnabled: true, autoDailyBetsEnabled: true, lastIngestedAt, lastIngestDateKey }`
  - `GroupReactionPayout`: `{ dateKey (unique), settledAt, tiePolicy, totalAwarded, winners: [{ rank, participantKey, displayName, linkedUserId, reacts, coinsAwarded, paid }] }`
- **API Endpoints (`/api/group-reacts`):**
  - `POST /api/group-reacts/ingest`: Verified with HMAC-SHA256 (`X-Ingest-Timestamp` within ±5 min + `X-Ingest-Signature: sha256=<hex>` over `${timestamp}.${rawBody}` using `process.env.REACT_INGEST_SECRET`). Body: `{ dateKey, generatedAt, participants: [{ participantKey, pushNameHint, todayReacts, allTimeReacts }] }`. Upserts participants, updates `todayReacts`/`allTimeReacts`/`dailyTotals.set(dateKey, todayReacts)`, preserves admin-edited `displayName`/`linkedUserId`/`linkedMemberSlug`/`visible`.
  - `GET /api/group-reacts/leaderboard`: Public/auth read returning `{ dateKey, timezone: 'Africa/Cairo', lastIngestedAt, nextResetAt, dailyPrizes, tiePolicy, yesterdayPayout, entries }` where `entries` only includes `visible: true` participants (never exposing `pushNameHint` publicly unless no `displayName` is set — fallback `"Member #N"` if unmapped; never exposing phone numbers).
  - `GET /api/group-reacts/admin/state`: Staff-only (`admin`/`global-admin`/`game-master`), returns all participants with `pushNameHint`, config, last 14 payouts, and list of human RPS users + member slugs for dropdown mapping.
  - `PATCH /api/group-reacts/admin/participants/:participantKey`: Staff-only inline edit of `{ displayName, linkedUserId, linkedMemberSlug, visible }`.
  - `PUT /api/group-reacts/admin/config`: Staff-only update of `{ dailyPrizes, tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled }`.
  - `POST /api/group-reacts/admin/simulate`: Staff-only fake-event simulator (`{ mode: 'seed-demo' | 'burst' | 'spam-toggle-check' | 'settle-day', dateKey? }`).
- **Daily Cairo Midnight Job (`groupReactionPayoutJob.js`):**
  - Scheduled `'1 0 * * *'` with `{ timezone: 'Africa/Cairo' }` plus exported `settleCairoDay(dateKey)` and `ensureDailyReactionBet(dateKey)`.
  - Idempotently settles `dateKey`: awards `dailyPrizes` (rank 1..N; ties split pot evenly when `tiePolicy === 'split'` or full prize when `'full'`) to linked RPS users (`$inc: { balance }`), logs `ActivityFeed` `reaction_crown`, optionally nudges `linkedMemberSlug` `rps-member` stock price (`applyReactionMomentum`), settles any open auto-daily group reaction `Bet` for that `dateKey`, and opens the next day's auto-generated daily prediction `Bet` (*"Top group reaction earner today"*).

### 1.3 Economy Bots Rebalance & Market Accuracy
- **Realistic Bot Rules (`backend/jobs/botSimulationJob.js`):**
  - Spawn starting balance: `400..1200` (down from `3500..15970`).
  - Cairo circadian activity gate: bots sleep/slow down between `01:00–09:00` `Africa/Cairo` (~10% tick participation) and peak evenings (`18:00–00:00`), never running full 24/7 loops.
  - Remove unconditional 5-minute free-cash printer: cap passive bot puzzle/click earnings to real human limits (`MAX_FRENZY_PER_HOUR`, 1 daily puzzle/day).
  - Negative-EV casino math + 2% `HOUSE_TAX_RATE`:
    - Blackjack (~47.5% win -> +0.98x net vs -1.0x loss)
    - Slots (~31% win -> +2.1x net vs -1.0x loss)
    - Minefield (~44% win -> +1.15x net vs -1.0x loss)
    - CoinFlip (48.5% win -> +0.96x net vs -1.0x loss)
    - RPS (fair 1/3-1/3-1/3 vs bot bias, 2% tax on wins)
    - Click / Puzzle (implemented cleanly with realistic modest rewards)
  - Strict 24-hour `lastDividendAt` check matching human `claimDividends`.
  - Light finite-budget participation in open `Bet`s (1 small prediction per bot per bet), active `Auction`s (capped at 15% balance), and active `BossRaid`s.
  - Export `recalibrateEconomyBots()` (plus CLI `backend/scripts/recalibrateBots.js` and `POST /api/admin/bots/recalibrate`) to normalize existing bloated bot accounts back to `1,000–12,000` coins and proportionate portfolios.
- **Market & Economy Fixes:**
  - `marketUniverse.js`: Default `MARKET_STOCK_LIMIT=25`, `MARKET_CRYPTO_LIMIT=3` so the 28 `rps-member` stocks + ~25 iconic external stocks + BTC/ETH/SOL stay fast and navigable.
  - `marketController.js`: Remove constant `+0.02` upward drift bias in `driftAsset` (replace with mean-reverting drift centered around `basePrice`); fix inverted `recordRpsMarketOutcome` (`userWon ? +0.05 : -0.05`, bounded); add `applyReactionMomentum(slug, relativeScore)` capped at ±8%/day.
  - `economyController.js`: Compute `portfolioValue` using live `MarketAsset.currentPrice` instead of `pos.avgPrice`.

### 1.4 Standardized Game, Leaderboard, Bailout & App Meta APIs
- **Consistent response contract:** Every game action returns `{ balance, ... }` so web (`syncBalance`) and Kotlin Android update coin displays immediately without extra round-trips.
- **Interactive Live Crash:**
  - `POST /api/games/crash/start`: Body `{ betAmount, autoCashout? }` -> debits bet, creates `CrashSession` with server-generated provably-bounded `crashPoint` (never leaked in response!), returns `{ sessionId, bet, autoCashout, startedAt, balance }`.
  - `POST /api/games/crash/cashout`: Body `{ sessionId, multiplier }` -> server verifies elapsed time allows `multiplier` (using deterministic curve `M(t) = exp(0.065 * tSec)` so client and server agree within small network tolerance), settles win if `multiplier <= session.crashPoint` else busts and reveals `crashPoint`, records history + `ActivityFeed` on ≥3x wins, returns `{ won, crashPoint, cashedOutAt, payout, tax, balance }`.
  - `GET /api/games/crash/history`: Returns last 16 settled crash multipliers.
  - Legacy `POST /api/games/crash` preserved for instant auto-cashout rounds.
- **Minefield (`minefieldController.js`):**
  - Return `currentMultiplier`, `nextMultiplier`, `nextPotentialReward` on `start` and `reveal`.
  - On `cashout`, also return `mines` array so UI reveals the full board dimmed.
  - Only refund `prev.betAmount` on `startRound` if `prev.safeCount === 0` (preventing mid-round free undo).
- **Click Frenzy (`gameController.js`):** Support tier keys `'A': 5, 'B': 7, 'C': 10, 'D': 12, 'E': 15` alongside legacy icon keys.
- **Leaderboard (`leaderboardController.js`):** Support `?scope=humans|all|bots` (default `humans`) and `?sort=balance|wins|achievements`, returning `isBot`, `achievementsCount`, `winStreak`.
- **Broke Bailout & Live Feed (`userController.js`):**
  - `POST /api/user/bailout`: If liquid balance + live portfolio value < `50` and `lastBailoutAt` > 2 hours ago, credits `250` coins and returns `{ credited: 250, balance, nextBailoutAt }`.
  - `GET /api/user/feed`: Returns latest 25 `ActivityFeed` items + claimable indicators (`readySpinners`, `readyTasks`, `canBailout`).
- **App Version Meta (`appMetaController.js`):**
  - `GET /api/app/version`: Returns `{ platform: 'android', versionCode, versionName, downloadUrl, releaseNotes, minSupportedVersionCode }` for Kotlin APK in-app update banner.

### 1.5 Web Casino Remaster & 60fps Mobile Polish
- **Shared primitives:** `soundEngine.js` (Web Audio synth + haptics + mute), `QuickBetBar.jsx`, `RollingBalance.jsx`, `SvgSymbols.jsx`.
- **CSS mobile optimization (`index.css`):** Keep `backdrop-filter` only on fixed navbars/bottom dock; use layered dark specular surfaces on cards/inputs; animate strictly `transform`/`opacity` or `<canvas>`.
- **Debloating & Consolidation:**
  - Merge `AdvancedArcade` into `Casino` (8 games in one clean casino desk: `Crash`, `Minefield` link/tab or dedicated, `Blackjack`, `Roulette`, `Slots`, `Coin Flip`, `Higher/Lower`, `Dice Duel`, `Bot Race`); keep `/games/advanced-arcade` redirecting cleanly to `/games/casino?game=crash` and `/investments` redirecting to `/market` so existing links never break.
  - Trim `/games` (`Games.jsx`) strictly to playable games (`Casino`, `Minefield`, `RPS Arena`, `Spinner`, `Puzzle Rush`, `Click Frenzy`, `Pet Sanctuary`).
  - Fold Pet Sanctuary sub-views (`Gacha`, `Shop`, `Breeding`) into instant in-page tabs inside `SanctuaryPage.jsx` while keeping sub-routes functional; fix `toast.info` crash and remove `window.location.reload()`.
  - Slim `Dashboard.jsx` to a clean Command Hub + collapsible Trades/Transfers drawer.
  - Tabbed `EconomyHub.jsx` (`Cards & Packs` | `Raids & Guilds` | `Auctions & Staking`), memoized SVG art.
  - Default `Market.jsx` to `Member Stocks` first, memoized SVG art.
  - Tappable grid cells in `PuzzleRush.jsx` for Mini Queens & Nonogram on mobile.
  - `Navbar.jsx`: Live `RollingBalance`, `Leaderboard` link, Sound Mute toggle, ready-to-claim dot, Broke Bailout trigger when broke.
  - `AdminPanel.jsx`: New **Group Reacts** tab (participant mapping, daily prizes, tie policy, Fake-Event Simulator buttons) + **Recalibrate Bots** action.

---

## Phase 2: Hardened `whatsmeow` Go Listener (`collector/`)
- Standalone Go module with vendored dependencies (`go mod vendor`) and `modernc.org/sqlite`.
- Mandatory audit hardening: `waLog.Noop`, silent `libsignal/logger.Setup`, `cli.SetProxy(nil)`, `deviceStore.Contacts = &store.NoopStore{}`, `deviceStore.ChatSettings = &store.NoopStore{}`, target-group-scoped `MsgSecrets`, `ManualHistorySyncDownload` toggle.
- State schema: `messages(msg_hash PRIMARY KEY, author_key, sent_at)` + `reactions(msg_hash, reactor_key, reacted_at, PRIMARY KEY (msg_hash, reactor_key))`. Counts ALL reactions, deletes row on unreact (`""`).
- Privacy boundary: `participantKey = HMAC-SHA256(KEY_SALT, canonicalJID)[:16]`; pushes only `{ dateKey, participants: [{ participantKey, pushNameHint, todayReacts, allTimeReacts }] }` every 60s via HMAC-signed `POST /api/group-reacts/ingest`.
- Includes `--simulate` offline CLI flag and comprehensive Go unit tests (anti-spam toggle bursts, Cairo midnight rollover, LID<->PN normalization, HMAC signing).

---

## Phase 3: Native Kotlin Android App (`android/`)
- Kotlin + Jetpack Compose + Material 3 + OkHttp/Retrofit + Kotlinx Serialization + Coroutines/Flow + `SoundPool` + `VibrationEffect`.
- *Yu-Gi-Oh! BAM*-grade kinetic UI layer: `BamCardSlam`, `HolographicFoilCard` (tilt + specular sweep), `RollingCoinCounter` (HP-tick style with shake on loss/surge on win), `ImpactShockwave`, `CrashCurveCanvas`, 3D-flipping `MinefieldTile`.
- Connects directly to `https://rps.elfeel.me/api` (plus configurable dev URL for local testing); checks `GET /api/app/version` for in-app APK update prompts.
- Covers 100% of player-facing features (Admin stays web-only).
- Signed release APK built and verified locally with persistent keystore (gitignored).
