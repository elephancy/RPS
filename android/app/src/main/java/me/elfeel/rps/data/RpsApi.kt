package me.elfeel.rps.data

import okhttp3.MultipartBody
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

interface RpsApi {
    @POST("auth/login")
    suspend fun login(@Body request: LoginRequest): AuthResponse

    @POST("auth/register")
    suspend fun register(@Body request: RegisterRequest): RegisterResponse

    @POST("auth/verify-email")
    suspend fun verifyEmail(@Body request: VerifyEmailRequest): AuthResponse

    @POST("auth/resend-verification")
    suspend fun resendVerification(@Body request: EmailRequest): MessageResponse

    @POST("auth/forgot-password")
    suspend fun forgotPassword(@Body request: EmailRequest): MessageResponse

    @POST("auth/reset-password")
    suspend fun resetPassword(@Body request: ResetPasswordRequest): AuthResponse

    @GET("user/me")
    suspend fun getMe(): MeResponse

    @POST("user/onboarding/complete")
    suspend fun completeOnboarding(): OnboardingCompleteResponse

    @GET("user/stats")
    suspend fun getUserStats(): UserStats

    @GET("user/search")
    suspend fun searchUsers(@Query("q") query: String): List<UserSummary>

    @GET("user/public/{username}")
    suspend fun getPublicProfile(@Path("username") username: String): PublicProfile

    @Multipart
    @POST("user/update")
    suspend fun updateProfile(@Part parts: List<MultipartBody.Part>): AccountUpdateResponse

    @POST("user/delete")
    suspend fun deleteAccount(@Body request: DeleteAccountRequest): MessageResponse

    @POST("user/send-money")
    suspend fun sendMoney(@Body request: TransferRequest): TransferResponse

    @POST("user/bailout")
    suspend fun claimBailout(): BailoutResponse

    @GET("user/feed")
    suspend fun getFeed(): FeedResponse

    @GET("leaderboard/users")
    suspend fun getLeaderboard(
        @Query("scope") scope: String = "humans",
        @Query("sort") sort: String = "balance"
    ): List<LeaderboardEntry>

    @GET("group-reacts/leaderboard")
    suspend fun getReactionLeaderboard(): ReactionLeaderboard

    @GET("games/leaderboard")
    suspend fun getGameLeaderboard(): GameLeaderboard

    @GET("games/progress")
    suspend fun getGameProgress(): GameProgress

    @POST("games/crash/start")
    suspend fun startCrash(@Body request: CrashStartRequest): CrashStartResponse

    @POST("games/crash/cashout")
    suspend fun cashOutCrash(@Body request: CrashCashoutRequest): CrashCashoutResponse

    @GET("games/crash/history")
    suspend fun getCrashHistory(): List<CrashHistoryEntry>

    @POST("games/crash")
    suspend fun playLegacyCrash(@Body request: LegacyCrashRequest): CrashCashoutResponse

    @POST("games/casino")
    suspend fun playCasino(@Body request: BetAmountRequest): CasinoResponse

    @GET("games/blackjack")
    suspend fun getBlackjack(): BlackjackResponse

    @POST("games/blackjack/start")
    suspend fun startBlackjack(@Body request: BetAmountRequest): BlackjackResponse

    @POST("games/blackjack/hit")
    suspend fun hitBlackjack(): BlackjackResponse

    @POST("games/blackjack/stand")
    suspend fun standBlackjack(): BlackjackResponse

    @POST("games/roulette")
    suspend fun playRoulette(@Body request: RouletteRequest): RouletteResponse

    @POST("games/slots")
    suspend fun playSlots(@Body request: BetAmountRequest): SlotsResponse

    @POST("games/coin-flip")
    suspend fun playCoinFlip(@Body request: GuessRequest): CoinFlipResponse

    @POST("games/higher-lower")
    suspend fun playHigherLower(@Body request: GuessRequest): HigherLowerResponse

    @POST("games/dice-duel")
    suspend fun playDiceDuel(@Body request: DiceDuelRequest): DiceDuelResponse

    @POST("games/bot-race")
    suspend fun playBotRace(@Body request: BotRaceRequest): BotRaceResponse

    @POST("games/plinko")
    suspend fun playPlinko(@Body request: PlinkoRequest): PlinkoResponse

    @GET("games/tower/active")
    suspend fun getTowerActive(): TowerActiveResponse

    @POST("games/tower/start")
    suspend fun startTower(@Body request: TowerStartRequest): TowerStartResponse

    @POST("games/tower/step")
    suspend fun stepTower(@Body request: TowerStepRequest): TowerStepResponse

    @POST("games/tower/cashout")
    suspend fun cashOutTower(@Body request: SessionRequest): TowerCashoutResponse

    @GET("games/minefield/active")
    suspend fun getMinefieldActive(): MinefieldActiveResponse

    @POST("games/minefield/start")
    suspend fun startMinefield(@Body request: MinefieldStartRequest): MinefieldStartResponse

    @POST("games/minefield/reveal")
    suspend fun revealMinefield(@Body request: MinefieldRevealRequest): MinefieldRevealResponse

    @POST("games/minefield/cashout")
    suspend fun cashOutMinefield(@Body request: SessionRequest): MinefieldCashoutResponse

    @GET("games/rps")
    suspend fun getRpsStats(): RpsStats

    @GET("games/rps/bots")
    suspend fun getRpsBots(): List<RpsBot>

    @GET("games/rps/invites")
    suspend fun getRpsInvites(): List<RpsInvite>

    @GET("games/rps/history")
    suspend fun getRpsHistory(): List<RpsHistoryEntry>

    @POST("games/rps")
    suspend fun playRps(@Body request: RpsPlayRequest): RpsPlayResponse

    @POST("games/{tier}")
    suspend fun spin(@Path("tier") tier: String): SpinnerResponse

    @GET("games/puzzles/next")
    suspend fun getNextPuzzle(
        @Query("type") type: String,
        @Query("difficulty") difficulty: String = "standard"
    ): VisualPuzzleNextResponse

    @POST("games/puzzles/solve")
    suspend fun solvePuzzle(@Body request: VisualPuzzleSolveRequest): VisualPuzzleSolveResponse

    @GET("games/puzzles/stats")
    suspend fun getPuzzleStats(): VisualPuzzleStatsResponse

    @GET("games/puzzle-rush")
    suspend fun getPuzzleRush(): PuzzleRushResponse

    @POST("games/puzzle-rush")
    suspend fun playPuzzleRush(@Body request: PuzzleRushRequest): PuzzleRushResult

    @GET("games/daily-arcade")
    suspend fun getDailyArcade(): DailyArcadeResponse

    @POST("games/daily-arcade/solve")
    suspend fun solveDailyArcade(@Body request: DailyArcadeRequest): DailyArcadeResult

    @GET("markets")
    suspend fun getMarket(@Query("category") category: String? = null): MarketResponse

    @GET("markets/{symbol}/history")
    suspend fun getMarketHistory(@Path("symbol") symbol: String): MarketHistoryResponse

    @POST("markets/buy")
    suspend fun buyAsset(@Body request: MarketTradeRequest): MarketTradeResponse

    @POST("markets/sell")
    suspend fun sellAsset(@Body request: MarketTradeRequest): MarketTradeResponse

    @POST("markets/dividends")
    suspend fun claimDividends(): MarketTradeResponse

    @POST("markets/prestige")
    suspend fun prestige(): PrestigeResponse

    @GET("economy")
    suspend fun getEconomy(): EconomyResponse

    @POST("economy/cards/open-pack")
    suspend fun openCardPack(@Body request: OpenPackRequest): OpenPackResponse

    @POST("economy/starter-pack")
    suspend fun claimStarterPack(): OpenPackResponse

    @POST("economy/cards/upgrade")
    suspend fun upgradeCard(@Body request: CardKeyRequest): EconomyActionResponse

    @POST("economy/craft")
    suspend fun craft(): EconomyActionResponse

    @POST("economy/auctions/{id}/bid")
    suspend fun bidAuction(@Path("id") id: String, @Body request: AmountRequest): EconomyActionResponse

    @POST("economy/loans")
    suspend fun borrowLoan(@Body request: AmountRequest): EconomyActionResponse

    @POST("economy/loans/{id}/repay")
    suspend fun repayLoan(@Path("id") id: String): EconomyActionResponse

    @POST("economy/insurance")
    suspend fun buyInsurance(@Body request: InsuranceRequest): EconomyActionResponse

    @POST("economy/staking")
    suspend fun createStake(@Body request: StakeRequest): EconomyActionResponse

    @POST("economy/staking/{id}/claim")
    suspend fun claimStake(@Path("id") id: String): EconomyActionResponse

    @POST("economy/guilds")
    suspend fun createGuild(@Body request: GuildRequest): EconomyActionResponse

    @POST("economy/guilds/{id}/join")
    suspend fun joinGuild(@Path("id") id: String): EconomyActionResponse

    @POST("economy/guilds/contribute")
    suspend fun contributeGuild(@Body request: AmountRequest): EconomyActionResponse

    @POST("economy/raid/attack")
    suspend fun attackRaid(@Body request: AmountRequest): EconomyActionResponse

    @POST("economy/raid/{id}/claim")
    suspend fun claimRaid(@Path("id") id: String): EconomyActionResponse

    @POST("economy/events")
    suspend fun createMarketEvent(): EconomyActionResponse

    @GET("bets/active")
    suspend fun getActiveBets(): List<Bet>

    @GET("bets/history")
    suspend fun getBetHistory(): BetHistoryResponse

    @GET("bets/{id}")
    suspend fun getBet(@Path("id") id: String): Bet

    @POST("bets/predict")
    suspend fun predict(@Body request: PredictionRequest): BetActionResponse

    @POST("bets/parlay")
    suspend fun placeParlay(@Body request: ParlayRequest): BetActionResponse

    @POST("requests/bets")
    suspend fun submitBetRequest(@Body request: BetRequestCreate): BetRequestRecord

    @GET("tasks")
    suspend fun getTasks(): TasksResponse

    @POST("tasks/complete")
    suspend fun completeTask(@Body request: TaskClaimRequest): TaskClaimResponse

    @GET("achievements")
    suspend fun getAchievements(): List<AchievementItem>

    @GET("store/items")
    suspend fun getStoreItems(): List<StoreItem>

    @GET("store/user")
    suspend fun getUserStore(): UserStoreResponse

    @POST("store/purchase")
    suspend fun purchaseStoreItem(@Body request: StorePurchaseRequest): UserStoreResponse

    @POST("store/consume/{id}")
    suspend fun consumeStoreItem(@Path("id") id: String): StoreConsumeResponse

    @GET("app/version")
    suspend fun getAppVersion(): AppVersion
}
