# RPS v2 Overhaul Specification (2026-12-05)

## 1. Product Vision & Design System
- **Visual Direction:** Clash Royale (elevated center-Play bottom game dock, compact top currency/streak HUD, icon-driven controls, zero verbose "Refresh" buttons, chest/pack anticipation) + Balatro (kinetic casino juice, floating/tilting cards, escalating multipliers, rising-pitch audio, micro-shake, flame streaks, crisp non-AI vector/heraldic art) + LinkedIn Games / Stake Originals (infinite rule-validated visual touch puzzles and thumb-first high-risk arcade boards).
- **Branding:** Magenta elephant brand mark (`frontend/public/assets/brand/logo.png` / `.ico`, Android adaptive + monochrome + `rps_elephant_logo.png`) and `.ico` default avatar preserved everywhere. Zero AI-generated imagery.
- **Staff Admin:** Strictly web-only (`/admin`). Not exposed in the Android app.
- **Removed Systems:** Pet Sanctuary (all 7 models, 7 controllers/routes, passive job, seeders, web pages, Android tabs/DTOs) and Click Frenzy (zero-risk filler).

## 2. Database & Performance Architecture (MongoDB)
- Keep MongoDB (preserving Hetzner Ops controller contract in `deploy/README.md`).
- Drop dead/retired models: `Game`, `Token`, `UserInventory`, `MiniGameSession`, `PendingBreed`, `PetItem`, `CosmeticItem`, `Critter`, `CritterSpecies`, `DailyPuzzle`.
- Slim `User.js`: remove `starterCritterAdoptedAt`, `publicProfileCreated`, `clickFrenzyClicks`, `games.nguLevel`, `games.nguRate`, `games.lastClickFrenzy`, `games.lastSpinDate`, dead `GAME_KEYS`; add `onboardingCompleted: Boolean` and `starterPackClaimed: Boolean`; move unbounded history writes (`transfer`, `purchase`, `rps`, `parlay`) to indexed `UserHistory` (180-day TTL); prune expired `activeEffects`; add compound leaderboard indexes `{ isBot: 1, balance: -1, _id: 1 }` and `{ isBot: 1, betsWon: -1, _id: 1 }`.
- TTL & operational indexes on `Log` (90d), `ActivityFeed` (7d), `CrashSession` (settledAt 14d + `{ user, status }`), `MinefieldSession` (endedAt 14d + `{ user, ended }`), `TowerSession` (endedAt 14d + `{ user, ended }`), `VisualPuzzleSession` (24h).
- **Market Speed (`<100ms`):**
  - 28 unique member stock tickers (`RPS-SAFW`, `RPS-EFFA`, `RPS-FEEL`, `RPS-SAME`, etc., zero collisions) sharing canonical `memberSlug` with `memberTiers.js`.
  - Curated options (~32 options across 8 liquid stocks, zero duplicate strikes) + 25 stocks + 3 crypto + 28 members = ~88 active assets.
  - Seed once on startup (`initMarketBackground()`); run external quote refreshes & simulated drift exclusively in a background timer with failure backoff.
  - `GET /api/markets` performs ZERO writes and ZERO external HTTP calls, serving from a lean in-memory cached snapshot with compact 24-point `sparkline` + `priceHistory` and single-query portfolio valuation.
- **Safe Credential-Preserving DB Reset (`backend/scripts/resetUserData.js`):**
  - Dry-run by default; requires `--execute`.
  - Preserves every user's `username`, `email`, `password` hash, `role`, `status`, `emailVerified`, `profileImage`, `isBot`, `botProfile`.
  - Resets human balances to `1000`, clears `prestigeLevel`/`winStreak`/stats/portfolios/inventory/activeEffects/badges/achievements, sets `onboardingCompleted = false` & `starterPackClaimed = false`, clears economy/bet/session/log collections, drops legacy Pet Sanctuary collections if present, and recalibrates economy bots.

## 3. Standardised v2 API Contracts
### Onboarding & Account
- `GET /api/user/me` -> `{ username, balance, profileImage, onboardingCompleted, starterPackClaimed }` (no pet `resources`).
- `POST /api/user/onboarding/complete` -> `{ onboardingCompleted: true, balance }`.
- `POST /api/economy/starter-pack` -> One-time free onboarding Member Stock pack (atomic: grants 1 random Member Stock share + 2 starter Member Cards, sets `starterPackClaimed = true`, returns `{ pack: 'starter-stock', pulls, stockDrops, balance }`).

### Packs & Member Stocks
- `POST /api/economy/cards/open-pack` `{ pack }` -> Atomic debit + grants.
  - Standard/higher packs (`rookie`, `standard`, `contender`, `elite`, `division`, `mythic`, `anomaly`) include a super-rare chance (`2%` -> `14%`) to award a live **Member Stock** drop (`1–3` shares) into `user.portfolio`.
  - New **`stock-vault`** pack (`35,000` coins): exclusively guarantees **3 Member Stock drops** (higher shares + weighted toward S/A/B/Z tiers) + bonus coin/card jackpot!
  - Response: `{ pack, cost, tax, pulls: MemberCard[], stockDrops: [{ symbol, name, tier, memberSlug, shares, currentPrice, totalValue }], bonusCoins, balance }`.

### Curated Arcade Games
- **Plinko:** `POST /api/games/plinko` `{ betAmount, risk: 'low'|'medium'|'high', rows: 8|12|16 }` -> `{ game: 'plinko', risk, rows, path: (0|1)[], bucket, multiplier, bet, payout, tax, won, balance, winStreak }`.
- **Dragon Tower:**
  - `GET /api/games/tower/active` -> `{ active, sessionId?, difficulty?, cols?, totalRows?, currentRow?, bet?, currentMultiplier?, nextMultiplier?, nextPotentialReward?, revealedRows? }`
  - `POST /api/games/tower/start` `{ betAmount, difficulty: 'easy'|'medium'|'hard' }` -> `{ sessionId, difficulty, cols, totalRows, currentRow: 0, bet, currentMultiplier: 1, nextMultiplier, nextPotentialReward, balance }`
  - `POST /api/games/tower/step` `{ sessionId, col }` -> `{ exploded, row, col, traps: number[], currentRow, currentMultiplier, nextMultiplier, potentialReward, nextPotentialReward, autoCashedOut, payout, balance, allTraps? }`
  - `POST /api/games/tower/cashout` `{ sessionId }` -> `{ reward, multiplier, allTraps: number[][], balance }`
- **Minefield:** Adds `GET /api/games/minefield/active` for clean resume/abandon reconciliation; fixes shielded mine accounting cleanly.
- **Crash:** Reconciles earned `autoCashout` consistently whether settled via cashout or superseded by a new round.
- **Upgraded Prize Wheel Spinners:** `POST /api/games/:tier` (`spinner`, `spinner12`, `spinnerDaily`, `spinnerWeekly`) -> atomic cooldown-first claim returning `{ reward, baseReward, boostedProfit, wedgeIndex, tier, nextSpin, balance }`.
- **RPS Duels:** Invites include `inviteId` & `expiresAt`; accepting by `inviteId` settles at the recorded buy-in.
- **Retained Casino Classics:** Blackjack, Roulette, Slots (fixing `slotsWins`), Coin Flip, Higher/Lower, Dice Duel, Bot Race.

### Infinite Visual Puzzles (100% Touch Visual, Zero Text Input, Rule-Validated)
- `GET /api/games/puzzles/next?type=queens|nonogram|tango|zip&difficulty=standard|hard`
  - Returns `{ puzzleId, type, difficulty, prompt, reward, streak: { current, best, solvedToday } }`.
- `POST /api/games/puzzles/solve` `{ puzzleId, solution }`
  - Validates `solution` against mathematical game rules (accepting ANY valid solution!), atomically marks `puzzleId` solved, increments streak & awards coins (`baseReward * streakMultiplier`), returns `{ valid: true, reward, streak, balance }` or `{ valid: false, message, conflicts? }`.
- `GET /api/games/puzzles/stats` -> `{ currentStreak, bestStreak, solvedToday, totalSolved, byType }`.

### Health & App Metadata
- `GET /api/health` verifies live MongoDB ping (`200 { ok: true, db: 'connected' }` or `503`).
- `GET /api/app/version` bumps to `versionCode: 2`, `versionName: '2.0.0'`, `minSupportedVersionCode: 2` (clean cutover with retired Pet Sanctuary `/me` schema).
