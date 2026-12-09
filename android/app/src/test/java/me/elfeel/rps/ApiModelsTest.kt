package me.elfeel.rps

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import me.elfeel.rps.data.*
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class ApiModelsTest {
    @Test
    fun authEndpointsUseMongoIdsAndAllowAnAlreadyVerifiedResponse() {
        val auth = decode<AuthResponse>(
            """{"token":"fixture-token","user":{"_id":"u1","username":"player","balance":104.5,
                "emailVerified":true,"profileImage":"/assets/avatars/default-avatar.ico"}}"""
        )
        assertEquals("u1", auth.user?.id)
        assertEquals(104.5, requireNotNull(auth.user).balance, 0.0)

        val registered = decode<RegisterResponse>(
            """{"message":"Check your email","email":"player@example.test","userId":"u1"}"""
        )
        assertEquals("u1", registered.userId)

        val verified = decode<AuthResponse>("""{"message":"Email already verified"}""")
        assertNull(verified.token)
        assertEquals("Email already verified", verified.message)
    }

    @Test
    fun decodesStatsFeedAndBailoutWithOptionalBadgesAndFractionalCoins() {
        val player = decode<UserStats>(
            """{"userId":"u1","username":"player","balance":27.5,"role":"user","logins":6,
                "portfolio":[{"symbol":"COIN","quantity":0.5,"avgPrice":40}],"inventory":[],
                "claimedAchievements":[],"currentBets":[],"activeEffects":[]}"""
        )
        assertEquals(27.5, player.balance, 0.0)
        assertEquals(0.5, player.portfolio.single().quantity, 0.0)
        assertTrue(player.onboardingCompleted)
        assertFalse(player.starterPackClaimed)
        assertEquals(0, player.puzzleStreak)

        val feed = decode<FeedResponse>(
            """{"items":[{"_id":"f1","type":"bailout","actor":"player","title":"Broke Bailout claimed",
                "amount":250,"createdAt":"2026-12-04T12:00:00.000Z"}],
                "badges":{"readySpinners":2,"readyTasks":1,"canBailout":true}}"""
        )
        assertEquals("f1", feed.items.single().id)
        assertEquals(true, feed.badges?.canBailout)
        assertNull(decode<FeedResponse>("""{"items":[]}""").badges)

        val bailout = decode<BailoutResponse>(
            """{"credited":250,"balance":277.5,"nextBailoutAt":"2026-12-04T14:00:00.000Z"}"""
        )
        assertEquals(277.5, bailout.balance, 0.0)
    }

    @Test
    fun leaderboardUsesDistinctUserAndGroupReactionShapes() {
        val users = decode<List<LeaderboardEntry>>(
            """[{"_id":"u2","username":"Bot","balance":1532,"isBot":true,
                "achievementsCount":5,"betsWon":1,"winStreak":2,"bestWinStreak":5}]"""
        )
        assertTrue(users.single().isBot)
        assertEquals(5, users.single().achievementsCount)

        val reactions = decode<ReactionLeaderboard>(
            """{"dateKey":"2026-12-04","timezone":"Africa/Cairo","lastIngestedAt":null,
                "nextResetAt":"2026-12-04T22:00:00.000Z","dailyPrizes":[2500,1000,500],"tiePolicy":"split",
                "yesterdayPayout":{"dateKey":"2026-12-03","settledAt":"2026-12-03T22:01:00Z",
                    "tiePolicy":"split","totalAwarded":1250,"winners":[{"rank":1,"participantKey":"member-1",
                    "displayName":"Member #1","linkedUserId":"u1","reacts":14,"coinsAwarded":1250,"paid":true}]},
                "entries":[{"participantKey":"member-1","displayName":"Member #1","linkedUserId":"u1",
                    "linkedUsername":"player","todayReacts":2,"allTimeReacts":42,"rankToday":2,"rankAllTime":1}]}"""
        )
        assertEquals("Africa/Cairo", reactions.timezone)
        assertEquals(1, reactions.entries.single().rankAllTime)
        assertEquals("player", reactions.entries.single().linkedUsername)
        assertTrue(requireNotNull(reactions.yesterdayPayout).winners.single().paid)
    }

    @Test
    fun groupReactionLeaderboardDecodesTopMessagesAndDefaultsMissingLists() {
        val baseFields = """
            "dateKey":"2026-12-04","timezone":"Africa/Cairo","nextResetAt":"2026-12-04T22:00:00Z",
            "dailyPrizes":[],"tiePolicy":"split","entries":[]
        """
        val legacy = decode<ReactionLeaderboard>("""{$baseFields}""")
        assertTrue(legacy.topMessagesToday.isEmpty())
        assertTrue(legacy.topMessagesAllTime.isEmpty())

        val withMessages = decode<ReactionLeaderboard>(
            """{$baseFields,
                "topMessagesToday":[{"authorKey":"member-1","displayName":"rubius","linkedUsername":"player",
                    "profileImage":"/assets/avatar.png","snippet":"i am go...","reacts":14,"dateKey":"2026-12-04"}],
                "topMessagesAllTime":[{"displayName":"Member #2","snippet":"another message","reacts":42},{}]}"""
        )
        assertEquals(
            GroupReactionTopMessage(
                authorKey = "member-1", displayName = "rubius", linkedUsername = "player",
                profileImage = "/assets/avatar.png", snippet = "i am go...", reacts = 14, dateKey = "2026-12-04"
            ),
            withMessages.topMessagesToday.single()
        )
        assertEquals(
            listOf(
                GroupReactionTopMessage(displayName = "Member #2", snippet = "another message", reacts = 42),
                GroupReactionTopMessage()
            ),
            withMessages.topMessagesAllTime
        )
    }

    @Test
    fun crashStartKeepsThePointHiddenAndSettlementAllowsABust() {
        val start = decode<CrashStartResponse>(
            """{"sessionId":"crash-1","bet":100,"autoCashout":null,
                "startedAt":"2026-12-04T12:00:00.000Z","curveRate":0.065,"balance":900}"""
        )
        assertNull(start.autoCashout)
        assertEquals(0.065, start.curveRate, 0.0)
        assertFalse(RpsJson.encodeToString(CrashStartResponse.serializer(), start).contains("crashPoint"))

        val result = decode<CrashCashoutResponse>(
            """{"game":"crash","sessionId":"crash-1","won":false,"crashPoint":1.27,"cashedOutAt":null,
                "bet":100,"payout":0,"tax":0,"balance":900,"winStreak":0}"""
        )
        assertFalse(result.won)
        assertNull(result.cashedOutAt)
        val history = decode<List<CrashHistoryEntry>>(
            """[{"crashPoint":1.27,"won":false,"cashedOutAt":null,"settledAt":"2026-12-04T12:00:04.000Z"}]"""
        )
        assertEquals(1.27, history.single().crashPoint, 0.0)
    }

    @Test
    fun crashCurveMatchesContinuousDisplayAndServerFloor() {
        assertEquals(1.0, crashMultiplierAt(-1.0), 0.0)
        assertEquals(1.0, crashMultiplierAt(0.0), 0.0)
        assertEquals(1.06715902438419, crashMultiplierAt(1.0), 1e-12)
        assertEquals(1.38403064598075, crashMultiplierAt(5.0), 1e-12)
        assertEquals(1.91554082901390, crashMultiplierAt(10.0), 1e-12)
        assertEquals(1.06, crashCashoutMultiplierAt(1.0), 0.0)
        assertEquals(1.38, crashCashoutMultiplierAt(5.0), 0.0)
        assertEquals(1.91, crashCashoutMultiplierAt(10.0), 0.0)
    }

    @Test
    fun blackjackReadAndMutationShareTheHandShape() {
        val state = """{"active":true,"bet":10,"deckSize":48,"finished":false,"result":null,
            "playerHand":["A♠","8♥"],"dealerHand":["9♣"],"playerTotal":19,"dealerTotal":9,"canHit":true,"canStand":true}"""
        assertNull(decode<BlackjackResponse>("""{"blackjack":$state}""").balance)
        val played = decode<BlackjackResponse>("""{"blackjack":$state,"balance":990}""")
        assertEquals(listOf("9♣"), played.blackjack.dealerHand)
        assertEquals(990.0, played.balance)
    }

    @Test
    fun casinoResultsDecodeLegacyWinAndStandardWonKeys() {
        val roulette = decode<RouletteResponse>(
            """{"win":true,"wager":25.25,"choice":"red","result":"red","payout":50.5,"boostedProfit":0,"balance":1000.25}"""
        )
        assertTrue(roulette.win)
        assertEquals(1000.25, roulette.balance, 0.0)
        val coin = decode<CoinFlipResponse>(
            """{"win":false,"wager":10,"guess":"heads","result":"tails","payout":0,"boostedProfit":0,"balance":990}"""
        )
        assertEquals("tails", coin.result)
        val slots = decode<SlotsResponse>(
            """{"win":false,"reel":["🍒","💎","🎰"],"payout":0,"boostedProfit":0,"combo":null,"balance":980}"""
        )
        assertEquals("💎", slots.reel[1])
        assertNull(slots.combo)
        val highLow = decode<HigherLowerResponse>(
            """{"game":"higher-lower","won":true,"current":4,"next":7,"guess":"higher","payout":18,"tax":1,"balance":998}"""
        )
        assertTrue(highLow.won)
        val dice = decode<DiceDuelResponse>(
            """{"game":"dice-duel","dice":[3,4],"sum":7,"target":7,"won":true,"payout":50,"tax":1,"balance":1040}"""
        )
        assertEquals(dice.sum, dice.dice.sum())
        val race = decode<BotRaceResponse>(
            """{"game":"bot-race","racer":"ByteJackal","winner":"EchoLynx","results":[
                {"name":"EchoLynx","speed":81,"clutch":7,"score":91.75}],"won":false,"payout":0,"tax":0,"balance":1030}"""
        )
        assertEquals(91.75, race.results.single().score, 0.0)
    }

    @Test
    fun minefieldRevealsMinesOnlyWhenTheRoundEnds() {
        val start = decode<MinefieldStartResponse>(
            """{"sessionId":"m1","rows":3,"cols":3,"minesCount":3,"extraSafeClicks":0,"mineReduction":0,
                "currentMultiplier":1,"nextMultiplier":1.47,"nextPotentialReward":147,"balance":900}"""
        )
        assertEquals(147.0, start.nextPotentialReward, 0.0)
        val safe = decode<MinefieldRevealResponse>(
            """{"exploded":false,"safeCount":1,"currentMultiplier":1.47,"nextMultiplier":2.35,
                "potentialReward":147,"nextPotentialReward":235,"extraSafeClicks":0,"balance":900}"""
        )
        assertNull(safe.mines)
        val exploded = decode<MinefieldRevealResponse>(
            """{"exploded":true,"mines":[1,4,8],"currentMultiplier":1.47,"nextMultiplier":null,
                "nextPotentialReward":0,"balance":900}"""
        )
        assertEquals(listOf(1, 4, 8), exploded.mines)
        assertNull(exploded.nextMultiplier)
        val settlement = decode<MinefieldCashoutResponse>("""{"reward":147,"mines":[1,4,8],"balance":1047}""")
        assertEquals(exploded.mines, settlement.mines)
    }

    @Test
    fun rpsSupportsPendingChallengesTiesAndHistory() {
        val challenge = decode<RpsPlayResponse>("""{"message":"Challenge sent","balance":1000}""")
        assertNull(challenge.userPick)
        val tie = decode<RpsPlayResponse>(
            """{"userPick":"rock","oppPick":"rock","winner":null,"opponent":"Bot","opponentType":"bot",
                "payout":0,"balance":1000,"opponentBalance":null}"""
        )
        assertEquals("rock", tie.oppPick)
        assertNull(tie.winner)
        val history = decode<List<RpsHistoryEntry>>(
            """[{"opponent":"Bot","opponentType":"bot","yourPick":"rock","theirPick":"rock","buyIn":10,
                "outcome":"draw","playedAt":"2026-12-04T12:00:00Z"}]"""
        )
        assertEquals("draw", history.single().outcome)
    }

    @Test
    fun spinnerReportsTheActualWinningWedgeAndCooldown() {
        val spinner = decode<SpinnerResponse>(
            """{"reward":90,"baseReward":60,"boostedProfit":30,"wedgeIndex":2,
                "options":[0,10,60,120],"tier":"spinner","nextSpin":"2026-12-04T13:00:00Z","balance":1090}"""
        )
        assertEquals(90.0, spinner.reward, 0.0)
        assertEquals(60.0, spinner.options[requireNotNull(spinner.wedgeIndex)], 0.0)
        assertEquals(30.0, spinner.boostedProfit)
        assertEquals("spinner", spinner.tier)
        assertEquals("2026-12-04T13:00:00Z", spinner.nextSpin)
    }

    @Test
    fun retainedPuzzleRushUsesStructuredQuestions() {
        val puzzles = decode<PuzzleRushResponse>(
            """{"puzzles":[{"id":"queens","type":"mini-queens","question":{"size":4}}],
                "wins":1,"solved":["other"],"resetAt":"2026-12-04T22:00:00Z",
                "streak":{"current":2,"best":3,"lastReward":10,"lastSolvedDate":"2026-12-04"}}"""
        )
        assertEquals("4", puzzles.puzzles.single().question.getValue("size").jsonPrimitive.content)
        assertEquals("2026-12-04", puzzles.streak.lastSolvedDate)
    }

    @Test
    fun marketAndEconomyUsePortfolioPricesCategoriesAndNamedLeagues() {
        val market = decode<MarketResponse>(
            """{"assets":[{"symbol":"MEMBER","name":"Member","category":"rps-member","basePrice":100,
                    "currentPrice":120,"priceHistory":[{"price":120,"recordedAt":"2026-12-04T12:00:00Z"}]}],
                "portfolio":[{"symbol":"MEMBER","quantity":2,"avgPrice":100,"currentPrice":120,"currentValue":240,
                    "gainLoss":40}],"portfolioValue":240,"balance":1000,"prestigeLevel":0,"prestigeMultiplier":1,
                "threshold":100000,"nextThreshold":100000,"nextMultiplier":1.1,"canPrestige":false}"""
        )
        assertEquals("rps-member", market.assets.single().category)
        assertEquals(240.0, market.portfolio.single().currentValue)
        val economy = decode<EconomyResponse>(
            """{"balance":1000,"league":"Bronze","cards":[{"cardKey":"m1","name":"Member","tier":"A","rarity":"rare",
                "xp":15,"level":1,"quantity":2,"power":12}],"auctions":[{"_id":"a1","title":"Player Auction",
                "startingBid":500,"currentBid":600,"endsAt":"2026-12-04T22:00:00Z",
                "highestBidder":{"_id":"u1","username":"player"}}],"events":[],"guild":null,"loans":[],
                "policies":[],"stakes":[],"raid":null,"meta":{"taxRate":0.02,
                    "leagues":[{"name":"Bronze","netWorth":0}],"packs":{"rookie":{"cost":750,"count":2,
                    "minRarity":null,"label":"Rookie pack","description":"Entry pack"}}}}"""
        )
        assertEquals("Bronze", economy.league)
        assertEquals(2, economy.cards.single().quantity)
        assertEquals(600.0, economy.auctions.single().currentBid, 0.0)
        assertEquals(750.0, economy.meta.packs.getValue("rookie").cost, 0.0)
    }

    @Test
    fun betsAndStoreUseOptionsAndDistinctHistoryRecords() {
        val bets = decode<List<Bet>>(
            """[{"_id":"b1","title":"Prediction","options":[{"_id":"o1","text":"Player","odds":1.5}],"predictions":[]}]"""
        )
        assertEquals("Player", bets.single().options.single().text)
        val history = decode<BetHistoryResponse>(
            """{"history":[{"betId":"b1","title":"Prediction","prediction":"Player","result":null,"isCorrect":null}]}"""
        )
        assertNull(history.history.single().isCorrect)
        val parlay = decode<BetActionResponse>("""{"message":"Parlay placed","totalOdds":2.4}""")
        assertEquals(2.4, parlay.totalOdds)
        val store = decode<UserStoreResponse>(
            """{"balance":420,"inventory":[{"item":{"_id":"s1","name":"Boost","effectType":"reward-multiplier",
                "effect":"2x reward","effectValue":2,"consumable":true},"quantity":2}],"purchaseHistory":[]}"""
        )
        assertEquals(2.0, store.inventory.single().item?.effectValue)
    }

    @Test
    fun onboardingReadsBothFlagsAndUsesTheFreePackReceipt() {
        val oldMe = decode<MeResponse>("""{"username":"player","balance":1000}""")
        assertTrue(oldMe.onboardingCompleted)
        assertFalse(oldMe.starterPackClaimed)
        val me = decode<MeResponse>(
            """{"username":"player","balance":1000,"profileImage":null,
                "onboardingCompleted":false,"starterPackClaimed":false}"""
        )
        assertFalse(me.onboardingCompleted)
        val stats = decode<UserStats>(
            """{"userId":"u1","username":"player","balance":1250,"onboardingCompleted":false,
                "starterPackClaimed":true,"puzzleStreak":3,"bestPuzzleStreak":7}"""
        )
        assertTrue(stats.starterPackClaimed)
        assertFalse(stats.onboardingCompleted)
        assertEquals(3, stats.puzzleStreak)
        assertEquals(7, stats.bestPuzzleStreak)
        val pack = decode<OpenPackResponse>(
            """{"pack":"starter-stock","balance":1250,"bonusCoins":250,
                "pulls":[{"cardKey":"m1","name":"Member A","tier":"A","rarity":"legendary"},
                    {"cardKey":"m2","name":"Member B","tier":"B","rarity":"epic"}],
                "stockDrops":[{"symbol":"RPS-FEEL","name":"Feel","tier":"A","memberSlug":"feel",
                    "shares":1,"currentPrice":120.5,"totalValue":120.5,"rarity":"legendary"}]}"""
        )
        assertEquals(0.0, pack.cost, 0.0)
        assertEquals(0.0, pack.tax, 0.0)
        assertEquals(250.0, pack.bonusCoins, 0.0)
        assertEquals(listOf("m1", "m2"), pack.pulls.map(MemberCard::cardKey))
        assertEquals(StockDrop("RPS-FEEL", "Feel", "A", "feel", 1, 120.5, 120.5, "legendary"),
            pack.stockDrops.single())
        val completion = decode<OnboardingCompleteResponse>("""{"onboardingCompleted":true,"balance":1250}""")
        assertTrue(completion.onboardingCompleted)
        assertEquals(1250.0, completion.balance, 0.0)
    }

    @Test
    fun plinkoAndTowerDecodePathsResumesAndSettlements() {
        val plinko = decode<PlinkoResponse>(
            """{"game":"plinko","risk":"high","rows":8,"path":[0,1,0,1,1,0,1,1],"bucket":5,
                "multiplier":2.4,"bet":100,"payout":232.8,"tax":7.2,"won":true,"balance":1132.8,"winStreak":2}"""
        )
        assertEquals(plinko.bucket, plinko.path.sum())
        assertEquals(plinko.rows, plinko.path.size)
        assertEquals(2, plinko.winStreak)
        assertEquals(232.8, plinko.payout, 0.0)
        assertEquals(PlinkoRequest(100.0, "high", 8),
            decode<PlinkoRequest>("""{"betAmount":100,"risk":"high","rows":8}"""))
        assertFalse(decode<TowerActiveResponse>("""{"active":false}""").active)
        val resumed = decode<TowerActiveResponse>(
            """{"active":true,"sessionId":"t1","difficulty":"medium","cols":3,"totalRows":8,"currentRow":1,
                "bet":100,"currentMultiplier":1.46,"nextMultiplier":2.18,"potentialReward":146,
                "nextPotentialReward":218,"revealedRows":[{"row":0,"col":1,"traps":[2]}]}"""
        )
        assertEquals(TowerRevealedRow(0, 1, listOf(2)), resumed.revealedRows.single())
        assertEquals(146.0, resumed.potentialReward)
        val start = decode<TowerStartResponse>(
            """{"sessionId":"t1","difficulty":"medium","cols":3,"totalRows":8,"currentRow":0,"bet":100,
                "currentMultiplier":1,"nextMultiplier":1.46,"nextPotentialReward":146,"balance":900}"""
        )
        assertEquals(0, start.currentRow)
        assertEquals(900.0, start.balance, 0.0)
        val step = decode<TowerStepResponse>(
            """{"exploded":false,"row":7,"col":0,"traps":[2],"currentRow":8,"currentMultiplier":24.86,
                "nextMultiplier":null,"potentialReward":2486,"nextPotentialReward":0,"autoCashedOut":true,
                "payout":2486,"balance":3386,"allTraps":[[1],[2]]}"""
        )
        assertTrue(step.autoCashedOut)
        assertNull(step.nextMultiplier)
        assertEquals(listOf(listOf(1), listOf(2)), step.allTraps)
        val payout = decode<TowerCashoutResponse>(
            """{"reward":146,"multiplier":1.46,"allTraps":[[2]],"balance":1046}"""
        )
        assertEquals(146.0, payout.reward, 0.0)
        assertEquals(listOf(listOf(2)), payout.allTraps)
        assertEquals(TowerStartRequest(100.0, "medium"),
            decode<TowerStartRequest>("""{"betAmount":100,"difficulty":"medium"}"""))
        assertEquals(TowerStepRequest("t1", 0, 2), decode<TowerStepRequest>("""{"sessionId":"t1","col":0,"row":2}"""))
    }

    @Test
    fun minefieldRestoresShieldedMinesWithoutDisclosingHiddenCells() {
        assertFalse(decode<MinefieldActiveResponse>("""{"active":false}""").active)
        val active = decode<MinefieldActiveResponse>(
            """{"active":true,"sessionId":"m1","rows":3,"cols":3,"minesCount":2,"betAmount":100,
                "revealedCells":[0,4],"shieldedMines":[4],"safeCount":1,"extraSafeClicks":1,
                "cleared":false,"currentMultiplier":1.25,"nextMultiplier":1.65,
                "potentialReward":125,"nextPotentialReward":165}"""
        )
        val revealed = decode<MinefieldRevealResponse>(
            """{"exploded":false,"shieldedMines":[4],"safeCount":1,"extraSafeClicks":1,
                "currentMultiplier":1.25,"nextMultiplier":1.65,"potentialReward":125,
                "nextPotentialReward":165,"balance":900}"""
        )
        assertEquals(listOf(0, 4), active.revealedCells)
        assertEquals(listOf(4), active.shieldedMines)
        assertEquals(active.shieldedMines, revealed.shieldedMines)
        assertNull(revealed.mines)
    }

    @Test
    fun marketHistoryAndStockVaultUseV2Fields() {
        val asset = decode<MarketAsset>(
            """{"symbol":"RPS-FEEL","name":"Feel","category":"rps-member","basePrice":100,"currentPrice":120,
                "memberSlug":"feel","tier":"A","sparkline":[100,115,120]}"""
        )
        assertEquals("feel", asset.memberSlug)
        assertEquals("A", asset.tier)
        assertEquals(listOf(100.0, 115.0, 120.0), asset.sparkline)
        val history = decode<MarketHistoryResponse>(
            """{"symbol":"RPS-FEEL","priceHistory":[{"price":120,"recordedAt":"2026-12-05T12:00:00.000Z"}]}"""
        )
        assertEquals(asset.symbol, history.symbol)
        assertEquals(120.0, history.priceHistory.single().price, 0.0)
        assertJson(
            """{"symbol":"RPS-FEEL","quantity":1.0}""",
            RpsJson.encodeToString(MarketTradeRequest.serializer(), MarketTradeRequest(asset.symbol, 1.0))
        )
        assertJson(
            """{"symbol":"RPS-FEEL","quantity":1.0,"sellAll":true}""",
            RpsJson.encodeToString(MarketTradeRequest.serializer(), MarketTradeRequest(asset.symbol, sellAll = true))
        )
        val vault = decode<CardPack>(
            """{"cost":35000,"count":3,"label":"Member Stock Vault","description":"Three guaranteed drops",
                "stockOnly":true,"guaranteedStocks":3}"""
        )
        assertTrue(vault.stockOnly)
        assertEquals(3, vault.guaranteedStocks)
        assertEquals(0.0, vault.stockDropChance, 0.0)
        val paid = decode<OpenPackResponse>("""{"pack":"rookie","cost":750,"tax":15,"balance":500}""")
        assertEquals(750.0, paid.cost, 0.0)
        assertEquals(15.0, paid.tax, 0.0)
        assertTrue(paid.stockDrops.isEmpty())
        assertTrue(paid.pulls.isEmpty())
    }

    @Test
    fun rpsInviteAcceptanceUsesRecordedBuyIn() {
        val invite = decode<RpsInvite>(
            """{"_id":"i1","inviteId":"i1","fromUsername":"Player","buyIn":50,"expiresAt":"2026-12-06T12:00:00Z"}"""
        )
        assertEquals("2026-12-06T12:00:00Z", invite.expiresAt)
        assertJson(
            """{"userChoice":"rock","inviteId":"i1"}""",
            RpsJson.encodeToString(RpsPlayRequest.serializer(), RpsPlayRequest(userChoice = "rock", inviteId = invite.inviteId))
        )
        val duel = decode<RpsPlayResponse>(
            """{"userPick":"rock","oppPick":"scissors","opponentType":"user","buyIn":50,"balance":1050}"""
        )
        assertEquals(50.0, duel.buyIn)
    }

    @Test
    fun visualPuzzlesKeepStructuredPromptsAndBothSolveOutcomes() {
        val next = decode<VisualPuzzleNextResponse>(
            """{"puzzleId":"p1","type":"zip","difficulty":"hard","prompt":{"size":6,"checkpoints":[[0,0],[0,1]]},
                "reward":300,"streak":{"current":3,"best":7,"solvedToday":4}}"""
        )
        assertEquals("6", next.prompt.getValue("size").jsonPrimitive.content)
        assertEquals(VisualPuzzleStreak(3, 7, 4), next.streak)
        val request = VisualPuzzleSolveRequest(next.puzzleId, Json.parseToJsonElement("""{"path":[[0,0],[0,1]]}"""))
        assertJson("""{"puzzleId":"p1","solution":{"path":[[0,0],[0,1]]}}""",
            RpsJson.encodeToString(VisualPuzzleSolveRequest.serializer(), request))
        val rejected = decode<VisualPuzzleSolveResponse>(
            """{"valid":false,"message":"The board does not satisfy the puzzle rules yet","conflicts":[[0,1],[2,3]]}"""
        )
        assertFalse(rejected.valid)
        assertEquals(listOf(listOf(0, 1), listOf(2, 3)), rejected.conflicts)
        assertNull(rejected.balance)
        val solved = decode<VisualPuzzleSolveResponse>("""{"valid":true,"reward":327,"streak":4,"balance":1327}""")
        assertTrue(solved.valid)
        assertEquals(4, solved.streak)
        assertEquals(1327.0, solved.balance)
        val stats = decode<VisualPuzzleStatsResponse>(
            """{"currentStreak":4,"bestStreak":7,"solvedToday":5,"totalSolved":12,
                "byType":{"queens":2,"nonogram":3,"tango":3,"zip":4}}"""
        )
        assertEquals(12, stats.totalSolved)
        assertEquals(4, stats.byType["zip"])
    }

    @Test
    fun appVersionSupportsRelativeDownloadsAndServerSettingsRejectProductionHttp() {
        val version = decode<AppVersion>(
            """{"platform":"android","versionCode":2,"versionName":"2.0.0","minSupportedVersionCode":2,
                "downloadUrl":"/downloads/rps-latest.apk","releaseNotes":"Live games"}"""
        )
        assertEquals("2.0.0", version.versionName)
        assertEquals(2, version.minSupportedVersionCode)
        assertEquals("/downloads/rps-latest.apk", version.downloadUrl)
        assertEquals("http://10.0.2.2:5000", SessionStore.normalizeBaseUrl("http://10.0.2.2:5000/api/"))
        assertEquals("http://localhost:5000", SessionStore.normalizeBaseUrl("http://localhost:5000"))
        assertEquals("https://rps.elfeel.me", SessionStore.normalizeBaseUrl("https://rps.elfeel.me/api"))
        assertNull(SessionStore.normalizeBaseUrl("http://rps.elfeel.me"))
        assertNull(SessionStore.normalizeBaseUrl("http://localhost.example:5000"))
        assertNull(SessionStore.normalizeBaseUrl("https://player:password@rps.elfeel.me"))
    }

    @Test
    fun retrofitCanConstructAllRouteAdapters() {
        val api = Retrofit.Builder()
            .baseUrl("https://rps.elfeel.me/api/")
            .addConverterFactory(RpsJson.asConverterFactory("application/json".toMediaType()))
            .validateEagerly(true)
            .build().create(RpsApi::class.java)
        assertNotNull(api)
    }

    private inline fun <reified T> decode(payload: String): T = RpsJson.decodeFromString(payload)

    private fun assertJson(expected: String, actual: String) {
        assertEquals(Json.parseToJsonElement(expected), Json.parseToJsonElement(actual))
    }
}
