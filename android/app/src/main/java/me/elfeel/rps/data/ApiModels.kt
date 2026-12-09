package me.elfeel.rps.data

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlin.math.exp
import kotlin.math.floor

val RpsJson = Json { ignoreUnknownKeys = true }

interface BalancePayload {
    val balance: Double?
    val winStreak: Int? get() = null
}

@Serializable data class ApiError(val message: String? = null, val error: String? = null,
    val code: String? = null, val nextBailoutAt: String? = null)
@Serializable data class MessageResponse(val message: String)
@Serializable data class LoginRequest(val username: String, val password: String)
@Serializable data class RegisterRequest(val username: String, val email: String, val password: String)
@Serializable data class EmailRequest(val email: String)
@Serializable data class VerifyEmailRequest(val email: String, val code: String? = null, val token: String? = null)
@Serializable data class ResetPasswordRequest(val email: String, val password: String,
    val code: String? = null, val token: String? = null)
@Serializable data class RegisterResponse(val message: String, val email: String, val userId: String)
@Serializable data class AuthResponse(val token: String? = null, val user: AccountUser? = null, val message: String? = null)
@Serializable data class AccountUser(@SerialName("_id") val id: String, val username: String,
    val balance: Double, val profileImage: String? = null, val email: String? = null, val role: String = "user")

@Serializable
data class UserStats(
    val userId: String,
    val username: String,
    override val balance: Double,
    val role: String = "user",
    val profileImage: String? = null,
    val prestigeLevel: Int = 0,
    val prestigeResets: Int = 0,
    val prestigeMultiplier: Double = 1.0,
    val lastPrestigeAt: String? = null,
    val betsPlaced: Int = 0,
    val betsWon: Int = 0,
    val storePurchases: Int = 0,
    val marketTrades: Int = 0,
    val dividendsClaimed: Int = 0,
    val logins: Int = 0,
    val tasksCompleted: Int = 0,
    val minefieldPlays: Int = 0,
    val minefieldWins: Int = 0,
    val puzzleSolves: Int = 0,
    val rpsPlays: Int = 0,
    val rpsWins: Int = 0,
    val casinoPlays: Int = 0,
    val casinoWins: Int = 0,
    val slotsPlays: Int = 0,
    val slotsWins: Int = 0,
    override val winStreak: Int = 0,
    val bestWinStreak: Int = 0,
    val portfolio: List<MarketPosition> = emptyList(),
    val claimedAchievements: List<JsonElement> = emptyList(),
    val badges: List<JsonElement> = emptyList(),
    val currentBets: List<Bet> = emptyList(),
    val inventory: List<StoreInventoryEntry> = emptyList(),
    val activeEffects: List<JsonObject> = emptyList(),
    val onboardingCompleted: Boolean = true,
    val starterPackClaimed: Boolean = false,
    val puzzleStreak: Int = 0,
    val bestPuzzleStreak: Int = 0
) : BalancePayload

@Serializable data class UserSummary(@SerialName("_id") val id: String? = null,
    val username: String, val profileImage: String? = null)
@Serializable data class PublicProfile(val username: String, val balance: Double, val profileImage: String? = null,
    val achievements: List<JsonElement> = emptyList(), val badges: List<JsonObject> = emptyList(),
    val inventory: List<StoreInventoryEntry> = emptyList())
@Serializable data class MeResponse(val username: String, override val balance: Double,
    val profileImage: String? = null, val onboardingCompleted: Boolean = true,
    val starterPackClaimed: Boolean = false) : BalancePayload
@Serializable data class OnboardingCompleteResponse(val onboardingCompleted: Boolean,
    override val balance: Double) : BalancePayload
@Serializable data class BailoutResponse(val credited: Double, override val balance: Double,
    val nextBailoutAt: String) : BalancePayload
@Serializable data class TransferRequest(val recipientUsername: String, val amount: Double)
@Serializable data class TransferResponse(val newBalance: Double) : BalancePayload {
    override val balance: Double get() = newBalance
}
@Serializable data class AccountUpdateResponse(val user: AccountUser, val token: String? = null)
@Serializable data class DeleteAccountRequest(val password: String)

@Serializable data class FeedItem(@SerialName("_id") val id: String? = null,
    val type: String, val actor: String? = null, val isBot: Boolean = false, val title: String,
    val detail: String? = null, val amount: Double? = null, val multiplier: Double? = null,
    val createdAt: String)
@Serializable data class FeedBadges(val readySpinners: Int = 0, val readyTasks: Int = 0, val canBailout: Boolean = false)
@Serializable data class FeedResponse(val items: List<FeedItem>, val badges: FeedBadges? = null)
@Serializable data class LeaderboardEntry(@SerialName("_id") val id: String, val username: String,
    val balance: Double, val profileImage: String? = null, val isBot: Boolean = false,
    val betsWon: Int = 0, val achievementsCount: Int = 0, val winStreak: Int = 0, val bestWinStreak: Int = 0)
@Serializable data class GameLeaderboardEntry(val username: String, val wins: Int, val games: Int? = null)
@Serializable data class GameLeaderboard(val rps: List<GameLeaderboardEntry>, val puzzleRush: List<GameLeaderboardEntry>)
@Serializable data class ReactionEntry(val participantKey: String, val displayName: String,
    val linkedUserId: String? = null, val linkedMemberSlug: String? = null, val todayReacts: Int,
    val allTimeReacts: Int, val rankToday: Int, val rankAllTime: Int,
    val linkedUsername: String = "", val profileImage: String? = null)
@Serializable data class ReactionWinner(val rank: Int, val participantKey: String, val displayName: String,
    val linkedUserId: String? = null, val reacts: Int, val coinsAwarded: Double, val paid: Boolean)
@Serializable data class ReactionPayout(val dateKey: String, val settledAt: String, val tiePolicy: String,
    val totalAwarded: Double, val winners: List<ReactionWinner>)
@Serializable data class GroupReactionTopMessage(
    val authorKey: String = "",
    val displayName: String = "",
    val linkedUsername: String = "",
    val profileImage: String? = null,
    val snippet: String = "",
    val reacts: Int = 0,
    val dateKey: String = ""
)
@Serializable data class ReactionLeaderboard(val dateKey: String, val timezone: String,
    val lastIngestedAt: String? = null, val nextResetAt: String, val dailyPrizes: List<Double>,
    val tiePolicy: String, val yesterdayPayout: ReactionPayout? = null, val entries: List<ReactionEntry>,
    val topMessagesToday: List<GroupReactionTopMessage> = emptyList(),
    val topMessagesAllTime: List<GroupReactionTopMessage> = emptyList())

const val CRASH_CURVE_RATE = 0.065
fun crashMultiplierAt(elapsedSeconds: Double, rate: Double = CRASH_CURVE_RATE): Double =
    exp(rate * elapsedSeconds.coerceAtLeast(0.0))

// The display curve is continuous. The server verifies cashout using two decimal places, rounded down.
fun crashCashoutMultiplierAt(elapsedSeconds: Double, rate: Double = CRASH_CURVE_RATE): Double =
    floor(crashMultiplierAt(elapsedSeconds, rate) * 100) / 100

@Serializable data class BetAmountRequest(val betAmount: Double)
@Serializable data class CrashStartRequest(val betAmount: Double, val autoCashout: Double? = null)
@Serializable data class CrashStartResponse(val sessionId: String, val bet: Double, val autoCashout: Double? = null,
    val startedAt: String, override val balance: Double, val curveRate: Double = CRASH_CURVE_RATE,
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class CrashCashoutRequest(val sessionId: String, val multiplier: Double)
@Serializable data class LegacyCrashRequest(val betAmount: Double, val cashoutMultiplier: Double)
@Serializable data class CrashCashoutResponse(val won: Boolean, val crashPoint: Double,
    val cashedOutAt: Double? = null, val payout: Double, val tax: Double, override val balance: Double,
    val sessionId: String? = null, val game: String = "crash", val bet: Double? = null,
    val cashoutMultiplier: Double? = null, override val winStreak: Int? = null) : BalancePayload
@Serializable data class CrashHistoryEntry(val crashPoint: Double, val won: Boolean,
    val cashedOutAt: Double? = null, val settledAt: String)

@Serializable data class BlackjackState(val active: Boolean, val bet: Double, val deckSize: Int, val finished: Boolean,
    val result: String?, val playerHand: List<String>, val dealerHand: List<String>, val playerTotal: Int,
    val dealerTotal: Int, val canHit: Boolean, val canStand: Boolean)
@Serializable data class BlackjackResponse(val blackjack: BlackjackState,
    override val balance: Double? = null, override val winStreak: Int? = null) : BalancePayload
@Serializable data class RouletteRequest(val betAmount: Double, val color: String)
@Serializable data class GuessRequest(val betAmount: Double, val guess: String)
@Serializable data class RouletteResponse(val win: Boolean, val wager: Double, val choice: String,
    val result: String, val payout: Double, val boostedProfit: Double, override val balance: Double,
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class CoinFlipResponse(val win: Boolean, val wager: Double, val guess: String,
    val result: String, val payout: Double, val boostedProfit: Double, override val balance: Double,
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class CasinoResponse(val win: Boolean, val wager: Double, val payout: Double,
    val boostedProfit: Double, override val balance: Double, override val winStreak: Int? = null) : BalancePayload
@Serializable data class SlotsResponse(val reel: List<String>, val win: Boolean, val payout: Double,
    val boostedProfit: Double, val combo: String? = null, override val balance: Double,
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class HigherLowerResponse(val current: Int, val next: Int, val guess: String, val won: Boolean,
    val payout: Double, val tax: Double, override val balance: Double, val game: String = "higher-lower",
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class DiceDuelRequest(val betAmount: Double, val target: Int)
@Serializable data class DiceDuelResponse(val dice: List<Int>, val sum: Int, val target: Int, val won: Boolean,
    val payout: Double, val tax: Double, override val balance: Double, val game: String = "dice-duel",
    override val winStreak: Int? = null) : BalancePayload
@Serializable data class BotRaceRequest(val betAmount: Double, val racer: String)
@Serializable data class RacerResult(val name: String, val speed: Int, val clutch: Int, val score: Double)
@Serializable data class BotRaceResponse(val racer: String, val winner: String, val results: List<RacerResult>,
    val won: Boolean, val payout: Double, val tax: Double, override val balance: Double,
    val game: String = "bot-race", override val winStreak: Int? = null) : BalancePayload

@Serializable data class PlinkoRequest(val betAmount: Double, val risk: String, val rows: Int)
@Serializable data class PlinkoResponse(val game: String, val risk: String, val rows: Int, val path: List<Int>,
    val bucket: Int, val multiplier: Double, val bet: Double, val payout: Double, val tax: Double,
    val won: Boolean, override val balance: Double, override val winStreak: Int) : BalancePayload

@Serializable data class TowerRevealedRow(val row: Int, val col: Int, val traps: List<Int>)
@Serializable data class TowerActiveResponse(val active: Boolean, val sessionId: String? = null,
    val difficulty: String? = null, val cols: Int? = null, val totalRows: Int? = null,
    val currentRow: Int? = null, val bet: Double? = null, val currentMultiplier: Double? = null,
    val nextMultiplier: Double? = null, val potentialReward: Double? = null,
    val nextPotentialReward: Double? = null, val revealedRows: List<TowerRevealedRow> = emptyList())
@Serializable data class TowerStartRequest(val betAmount: Double, val difficulty: String)
@Serializable data class TowerStartResponse(val sessionId: String, val difficulty: String, val cols: Int,
    val totalRows: Int, val currentRow: Int, val bet: Double, val currentMultiplier: Double,
    val nextMultiplier: Double, val nextPotentialReward: Double, override val balance: Double,
    val potentialReward: Double? = null, override val winStreak: Int? = null) : BalancePayload
@Serializable data class TowerStepRequest(val sessionId: String, val col: Int, val row: Int)
@Serializable data class TowerStepResponse(val exploded: Boolean, val row: Int, val col: Int,
    val traps: List<Int>, val currentRow: Int, val currentMultiplier: Double, val nextMultiplier: Double?,
    val potentialReward: Double, val nextPotentialReward: Double, val autoCashedOut: Boolean,
    val payout: Double, override val balance: Double, val allTraps: List<List<Int>>? = null,
    val sessionId: String? = null, val difficulty: String? = null, val cols: Int? = null,
    val totalRows: Int? = null, val bet: Double? = null, override val winStreak: Int? = null) : BalancePayload
@Serializable data class TowerCashoutResponse(val reward: Double, val multiplier: Double,
    val allTraps: List<List<Int>>, override val balance: Double, override val winStreak: Int? = null) : BalancePayload

@Serializable data class MinefieldActiveResponse(val active: Boolean, val sessionId: String? = null,
    val rows: Int? = null, val cols: Int? = null, val minesCount: Int? = null, val betAmount: Double? = null,
    val revealedCells: List<Int> = emptyList(), val shieldedMines: List<Int> = emptyList(),
    val safeCount: Int = 0, val extraSafeClicks: Int = 0, val cleared: Boolean = false,
    val currentMultiplier: Double? = null, val nextMultiplier: Double? = null,
    val potentialReward: Double? = null, val nextPotentialReward: Double? = null)
@Serializable data class MinefieldStartRequest(val betAmount: Double, val rows: Int, val cols: Int, val mines: Int)
@Serializable data class MinefieldRevealRequest(val sessionId: String, val cellIndex: Int)
@Serializable data class SessionRequest(val sessionId: String)
@Serializable data class MinefieldStartResponse(val sessionId: String, val rows: Int, val cols: Int,
    val minesCount: Int, val currentMultiplier: Double, val nextMultiplier: Double,
    val nextPotentialReward: Double, val extraSafeClicks: Int = 0, val mineReduction: Int = 0,
    override val balance: Double, override val winStreak: Int? = null) : BalancePayload
@Serializable data class MinefieldRevealResponse(val exploded: Boolean, val currentMultiplier: Double,
    val nextMultiplier: Double?, val nextPotentialReward: Double, val safeCount: Int? = null,
    val potentialReward: Double? = null, val extraSafeClicks: Int? = null, val mines: List<Int>? = null,
    override val balance: Double, val shieldedMines: List<Int> = emptyList(),
    val cleared: Boolean = false, override val winStreak: Int? = null) : BalancePayload
@Serializable data class MinefieldCashoutResponse(val reward: Double, val mines: List<Int>,
    override val balance: Double, override val winStreak: Int? = null) : BalancePayload

@Serializable data class RpsStats(val wins: Int, val games: Int)
@Serializable data class RpsBot(val name: String, val title: String, val mood: String, val quip: String)
@Serializable data class RpsInvite(@SerialName("_id") val id: String, val fromUsername: String, val buyIn: Double,
    val inviteId: String = id, val expiresAt: String? = null)
@Serializable data class RpsHistoryEntry(val opponent: String? = null, val opponentType: String? = null,
    val opponentMood: String? = null, val yourPick: String? = null, val theirPick: String? = null,
    val outcome: String? = null, val buyIn: Double? = null, val playedAt: String? = null)
@Serializable data class RpsPlayRequest(val opponentUsername: String = "", val buyIn: Double = 0.0,
    val userChoice: String, val inviteId: String? = null, val opponentType: String? = null)
@Serializable data class RpsPlayResponse(override val balance: Double, val message: String? = null,
    val userPick: String? = null, val oppPick: String? = null, val winner: String? = null,
    val opponent: String? = null, val opponentType: String? = null, val opponentMood: String? = null,
    val quip: String? = null, val payout: Double? = null, val opponentBalance: Double? = null,
    val buyIn: Double? = null, val inviteId: String? = null, val expiresAt: String? = null,
    override val winStreak: Int? = null) : BalancePayload

enum class SpinnerTier(val path: String) {
    HOURLY("spinner"), TWELVE_HOUR("spinner12"), DAILY("spinnerDaily"), WEEKLY("spinnerWeekly")
}
@Serializable data class SpinnerResponse(val reward: Double, val nextSpin: String,
    override val balance: Double, val baseReward: Double? = null, val boostedProfit: Double? = null,
    val wedgeIndex: Int? = null, val options: List<Double> = emptyList(), val tier: String? = null) : BalancePayload
@Serializable data class SpinnerConfig(val rewardOptions: List<Double>, val weights: List<Double>)
@Serializable data class PuzzleStats(val wins: Int, val resetAt: String? = null)
@Serializable data class GamblingStats(val won: Double, val lost: Double)
@Serializable data class GameProgress(val unlockedGames: List<String> = emptyList(),
    val blackjack: BlackjackState, val cooldowns: Map<String, String?>, val spinners: Map<String, SpinnerConfig>,
    val readySpinners: Int = 0, val rpsStats: RpsStats, val puzzleStats: PuzzleStats, val gambling: GamblingStats,
    val plays: Map<String, Int>)
@Serializable data class VisualPuzzleStreak(val current: Int, val best: Int, val solvedToday: Int)
@Serializable data class VisualPuzzleNextResponse(val puzzleId: String, val type: String, val difficulty: String,
    val prompt: JsonObject, val reward: Double, val streak: VisualPuzzleStreak)
@Serializable data class VisualPuzzleSolveRequest(val puzzleId: String, val solution: JsonElement)
@Serializable data class VisualPuzzleSolveResponse(val valid: Boolean, val reward: Double? = null,
    val streak: Int? = null, override val balance: Double? = null, val message: String? = null,
    val conflicts: List<List<Int>> = emptyList()) : BalancePayload
@Serializable data class VisualPuzzleStatsResponse(val currentStreak: Int, val bestStreak: Int,
    val solvedToday: Int, val totalSolved: Int, val byType: Map<String, Int>)
@Serializable data class Puzzle(val id: String, val type: String, val question: JsonObject)
@Serializable data class PuzzleStreak(val current: Int = 0, val best: Int = 0,
    val lastReward: Double = 0.0, val lastSolvedDate: String? = null)
@Serializable data class PuzzleRushResponse(val puzzles: List<Puzzle>, val wins: Int, val solved: List<String>,
    val resetAt: String, val streak: PuzzleStreak)
@Serializable data class PuzzleRushRequest(val puzzleId: String, val answer: JsonElement)
@Serializable data class PuzzleRushResult(val reward: Double, val baseReward: Double, val streakBonus: Double,
    val streak: PuzzleStreak, val wins: Int, val solved: List<String>, val resetAt: String,
    override val balance: Double) : BalancePayload
@Serializable data class DailyArcadeResponse(val dateKey: String, val games: List<JsonObject>)
@Serializable data class DailyArcadeRequest(val gameId: String, val answer: JsonElement)
@Serializable data class DailyArcadeResult(val correct: Boolean, val gameId: String, val reward: Double,
    override val balance: Double) : BalancePayload

@Serializable data class MarketPricePoint(val price: Double, val recordedAt: String, val externalPrice: Double? = null,
    val change24h: Double? = null)
@Serializable data class MarketHistoryResponse(val symbol: String, val priceHistory: List<MarketPricePoint>)
@Serializable data class MarketAsset(@SerialName("_id") val id: String? = null, val symbol: String,
    val name: String, val category: String, val currentPrice: Double, val basePrice: Double, val risk: Double = 0.5,
    val dividendYield: Double = 0.0, val volatility: Double = 0.1, val volume: Double = 0.0,
    val description: String = "", val linkedTo: String = "", val externalSymbol: String = "",
    val externalPrice: Double? = null, val externalChange24h: Double? = null, val externalUpdatedAt: String? = null,
    val priceHistory: List<MarketPricePoint> = emptyList(), val memberSlug: String = "",
    val tier: String = "", val sparkline: List<Double> = emptyList())
@Serializable data class MarketPosition(val symbol: String, val quantity: Double, val avgPrice: Double,
    val name: String? = null, val category: String? = null, val risk: Double? = null, val dividendYield: Double? = null,
    val currentPrice: Double? = null, val currentValue: Double? = null, val gainLoss: Double? = null,
    val lastDividendAt: String? = null)
@Serializable data class MarketResponse(val assets: List<MarketAsset>, val portfolio: List<MarketPosition>,
    val portfolioValue: Double, override val balance: Double, val prestigeLevel: Int, val prestigeMultiplier: Double,
    val threshold: Double, val nextThreshold: Double, val nextMultiplier: Double,
    val canPrestige: Boolean) : BalancePayload
@OptIn(ExperimentalSerializationApi::class)
@Serializable data class MarketTradeRequest(val symbol: String, @EncodeDefault val quantity: Double = 1.0,
    val sellAll: Boolean = false)
@Serializable data class MarketTradeResponse(override val balance: Double, val portfolio: List<MarketPosition>,
    val portfolioValue: Double, val payout: Double? = null, val dividendTotal: Double? = null) : BalancePayload
@Serializable data class PrestigeResponse(val message: String, override val balance: Double,
    val prestigeLevel: Int, val prestigeMultiplier: Double, val nextThreshold: Double,
    val nextMultiplier: Double) : BalancePayload

@Serializable data class MemberCard(@SerialName("_id") val id: String? = null,
    val cardKey: String, val name: String, val rarity: String, val tier: String, val level: Int = 1, val quantity: Int = 1,
    val xp: Double = 0.0, val power: Double = 0.0, val styleSeed: String = "", val image: String? = null)
@Serializable data class CardPack(val cost: Double, val count: Int, val minRarity: String? = null,
    val label: String, val description: String, val stockDropChance: Double = 0.0,
    val stockOnly: Boolean = false, val guaranteedStocks: Int = 0)
@Serializable data class LeagueThreshold(val name: String, val netWorth: Double)
@Serializable data class EconomyMeta(val taxRate: Double, val packs: Map<String, CardPack>,
    val leagues: List<LeagueThreshold>)
@Serializable data class AuctionBid(val bidder: String, val amount: Double, val placedAt: String? = null)
@Serializable data class Auction(@SerialName("_id") val id: String, val title: String, val startingBid: Double,
    val endsAt: String, val kind: String = "boost", val cardKey: String? = null, val description: String = "",
    val currentBid: Double = 0.0, val highestBidder: JsonElement? = null, val bids: List<AuctionBid> = emptyList(),
    val sinkTaxRate: Double = 0.05, val active: Boolean = true, val settled: Boolean = false)
@Serializable data class EconomyEvent(@SerialName("_id") val id: String, val name: String, val type: String,
    val endsAt: String, val modifier: Double = 1.0, val description: String = "", val startsAt: String? = null,
    val targetSymbol: String = "", val targetTier: String = "", val active: Boolean = true)
@Serializable data class Guild(@SerialName("_id") val id: String, val name: String, val tag: String, val owner: String,
    val members: List<String> = emptyList(), val treasury: Double = 0.0, val level: Int = 1, val xp: Double = 0.0,
    val seasonScore: Double = 0.0)
@Serializable data class Loan(@SerialName("_id") val id: String, val principal: Double, val outstanding: Double,
    val dueAt: String, val slot: Int? = null, val interestRate: Double = 0.12, val status: String = "active")
@Serializable data class InsurancePolicy(@SerialName("_id") val id: String, val type: String, val premium: Double,
    val expiresAt: String, val coverageRate: Double = 0.35, val maxCoverage: Double = 5000.0, val active: Boolean = true)
@Serializable data class Stake(@SerialName("_id") val id: String, val amount: Double, val lockedUntil: String,
    val claimedAt: String? = null, val apr: Double = 0.18, val status: String = "active")
@Serializable data class RaidContribution(val user: String, val damage: Double, val contributedAt: String? = null)
@Serializable data class BossRaid(@SerialName("_id") val id: String, val name: String, val bossKey: String,
    val maxHp: Double, val hp: Double, val endsAt: String, val rewardPool: Double = 0.0, val active: Boolean = true,
    val defeated: Boolean = false, val contributions: List<RaidContribution> = emptyList(),
    val claimedBy: List<String> = emptyList())
@Serializable data class EconomyResponse(override val balance: Double, val league: String,
    val cards: List<MemberCard>, val auctions: List<Auction>, val events: List<EconomyEvent>,
    val guild: Guild?, val loans: List<Loan>, val policies: List<InsurancePolicy>,
    val stakes: List<Stake>, val raid: BossRaid?, val meta: EconomyMeta) : BalancePayload
@Serializable data class OpenPackRequest(val pack: String = "standard")
@Serializable data class StockDrop(val symbol: String, val name: String, val tier: String, val memberSlug: String,
    val shares: Int, val currentPrice: Double, val totalValue: Double, val rarity: String)
@Serializable data class OpenPackResponse(val pack: String, val cost: Double = 0.0, val tax: Double = 0.0,
    val pulls: List<MemberCard> = emptyList(), override val balance: Double,
    val stockDrops: List<StockDrop> = emptyList(), val bonusCoins: Double = 0.0) : BalancePayload
@Serializable data class CardKeyRequest(val cardKey: String)
@Serializable data class AmountRequest(val amount: Double)
@Serializable data class InsuranceRequest(val type: String)
@Serializable data class StakeRequest(val amount: Double, val days: Int = 7)
@Serializable data class GuildRequest(val name: String, val tag: String)
@Serializable data class EconomyActionResponse(override val balance: Double? = null, val message: String? = null,
    val card: MemberCard? = null, val required: Int? = null, val auction: Auction? = null,
    val loan: Loan? = null, val policy: InsurancePolicy? = null, val stake: Stake? = null,
    val guild: Guild? = null, val raid: BossRaid? = null, val event: EconomyEvent? = null, val damage: Double? = null,
    val reward: Double? = null) : BalancePayload

@Serializable data class BetOption(@SerialName("_id") val id: String? = null, val text: String? = null,
    val label: String? = null, val odds: Double? = null)
@Serializable data class Bet(@SerialName("_id") val id: String, val title: String, val description: String? = null,
    val options: List<BetOption> = emptyList(), val predictions: List<JsonObject> = emptyList(),
    val result: JsonElement? = null, val endTime: String? = null, val status: String? = null,
    val dateKey: String? = null, val autoGenerated: Boolean = false)
@Serializable data class PredictionRequest(val betId: String, val choice: String, val amount: Double)
@Serializable data class ParlayLeg(val betId: String, val choice: String)
@Serializable data class ParlayRequest(val bets: List<ParlayLeg>, val amount: Double)
@Serializable data class BetActionResponse(val message: String, val bet: Bet? = null, val totalOdds: Double? = null,
    override val balance: Double? = null) : BalancePayload
@Serializable data class BetHistoryEntry(val betId: String, val title: String, val description: String? = null,
    val prediction: String, val result: String? = null, val isCorrect: Boolean? = null)
@Serializable data class BetHistoryResponse(val history: List<BetHistoryEntry>)
@Serializable data class BetRequestCreate(val title: String, val market: String = "", val oddsFormat: String = "decimal",
    val desiredOdds: String = "", val stake: String = "", val notes: String = "")
@Serializable data class BetRequestRecord(@SerialName("_id") val id: String, val title: String,
    val status: String = "pending")
@Serializable data class TaskItem(@SerialName("_id") val id: String, val title: String, val description: String = "",
    val reward: Double, val type: String, val goalType: String, val goalAmount: Double, val expiresAt: String? = null,
    val completedBy: List<String> = emptyList())
@Serializable data class TasksResponse(val tasks: List<TaskItem>)
@Serializable data class TaskClaimRequest(val taskId: String)
@Serializable data class TaskClaimResponse(val reward: Double, override val balance: Double? = null) : BalancePayload
@Serializable data class AchievementItem(@SerialName("_id") val id: String, val title: String,
    val claimedBy: List<String> = emptyList())

@Serializable data class StoreItem(@SerialName("_id") val id: String, val name: String, val type: String? = null,
    val emoji: String? = null, val image: String? = null, val description: String? = null, val price: Double? = null,
    val stock: Int? = null, val effect: JsonElement? = null, val effectType: String? = null,
    val effectValue: Double? = null, val duration: Double? = null, val consumable: Boolean = false)
@Serializable data class StoreInventoryEntry(val item: StoreItem?, val quantity: Int)
@Serializable data class UserStoreResponse(override val balance: Double, val inventory: List<StoreInventoryEntry>,
    val purchaseHistory: List<JsonObject>, val purchasedItem: StoreItem? = null) : BalancePayload
@Serializable data class StorePurchaseRequest(val itemId: String)
@Serializable data class StoreEffect(val effectType: String, val effectValue: Double, val sourceItem: String? = null,
    val sourceName: String? = null, val consumable: Boolean = true, val expiresAt: String? = null)
@Serializable data class StoreConsumeResponse(val message: String, val buff: StoreEffect)

@Serializable data class AppVersion(val platform: String, val versionCode: Int, val versionName: String,
    val downloadUrl: String, val releaseNotes: String, val minSupportedVersionCode: Int)
