package me.elfeel.rps.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material3.Tab
import androidx.compose.material3.SecondaryTabRow
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import me.elfeel.rps.data.GameLeaderboard
import me.elfeel.rps.data.GameLeaderboardEntry
import me.elfeel.rps.data.GroupReactionTopMessage
import me.elfeel.rps.data.LeaderboardEntry
import me.elfeel.rps.data.ReactionEntry
import me.elfeel.rps.data.ReactionLeaderboard
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonPink
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

private val boardPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp)
private val podiumColors = listOf(NeonAmber, Color(0xFFC9D8F4), Color(0xFFE6A47D))
private val cairoZone = ZoneId.of("Africa/Cairo")

private enum class BoardTab(val label: String, val icon: ImageVector) {
    Reactions("Reactions", Icons.Filled.EmojiEvents),
    Players("Players", Icons.Filled.People),
    Arcade("Arcade", Icons.Filled.SportsEsports)
}

private enum class ReactionPeriod(val label: String) {
    Today("Today (Cairo)"), AllTime("All-Time");

    fun rank(entry: ReactionEntry): Int = if (this == Today) entry.rankToday else entry.rankAllTime
    fun count(entry: ReactionEntry): Int = if (this == Today) entry.todayReacts else entry.allTimeReacts
}

private enum class PlayerScope(val label: String, val query: String) {
    Humans("Humans", "humans"), All("All", "all"), Bots("Bots", "bots")
}

private enum class PlayerSort(val label: String, val query: String) {
    Balance("Balance", "balance"), Wins("Wins", "wins"), Achievements("Achievements", "achievements")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeaderboardScreen(repository: RpsRepository) {
    val server by repository.serverUrl.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableStateOf(BoardTab.Reactions) }
    var reactionPeriod by rememberSaveable { mutableStateOf(ReactionPeriod.Today) }
    var playerScope by rememberSaveable { mutableStateOf(PlayerScope.Humans) }
    var playerSort by rememberSaveable { mutableStateOf(PlayerSort.Balance) }

    Column(Modifier.fillMaxSize()) {
        SecondaryTabRow(selectedTabIndex = tab.ordinal, containerColor = Color.Transparent,
            contentColor = NeonPink, modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
            BoardTab.entries.forEach { option ->
                Tab(selected = tab == option, onClick = { tab = option },
                    selectedContentColor = NeonPink,
                    unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    icon = { Icon(option.icon, null, Modifier.size(20.dp)) },
                    text = { Text(option.label, style = MaterialTheme.typography.labelLarge) })
            }
        }
        when (tab) {
            BoardTab.Reactions -> ReactionBoard(repository, server, reactionPeriod) { reactionPeriod = it }
            BoardTab.Players -> PlayersBoard(repository, server, playerScope, playerSort,
                onScope = { playerScope = it }, onSort = { playerSort = it })
            BoardTab.Arcade -> ArcadeBoards(repository, server)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun ReactionBoard(
    repository: RpsRepository,
    server: String,
    period: ReactionPeriod,
    onPeriod: (ReactionPeriod) -> Unit
) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var board by remember(server) { mutableStateOf<ReactionLeaderboard?>(null) }
    var failure by remember(server) { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var lastAnimatedPeriod by remember(server) { mutableStateOf<ReactionPeriod?>(null) }
    LaunchedEffect(repository, server, lifecycle, refresh) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (isActive) {
                screenRequest { repository.read { getReactionLeaderboard() } }
                    .onSuccess {
                        board = it
                        failure = null
                    }
                    .onFailure {
                        if (board == null) failure = it.screenMessage("Couldn’t load group reactions.")
                    }
                delay(1_000L)
            }
        }
    }

    val result = board
    val loading = result == null && failure == null
    PullToRefreshBox(isRefreshing = false, onRefresh = { if (!loading) refresh++ },
        modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = boardPadding, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                BoardHeader("Group Reactions", loading) { refresh++ }
                if (result != null) CairoResetCountdown(result.nextResetAt)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ReactionPeriod.entries.forEach {
                        FilterChip(selected = period == it, onClick = { onPeriod(it) }, label = { Text(it.label) })
                    }
                }
                failure?.let { ScreenError(it) }
            }
            if (loading) item { BoardLoading() }
            if (result != null) {
                item { CrownResults(result) }
                val ranked = result.entries.sortedBy(period::rank)
                val podium = ranked.filter { period.rank(it) in 1..3 && period.count(it) > 0 }
                    .groupBy(period::rank)
                if (podium.isNotEmpty()) item {
                    val animate = remember(period) { lastAnimatedPeriod != period }
                    ReactionPodium(podium, period, animate) { lastAnimatedPeriod = period }
                }
                val topMessages = when (period) {
                    ReactionPeriod.Today -> result.topMessagesToday
                    ReactionPeriod.AllTime -> result.topMessagesAllTime
                }
                if (topMessages.isNotEmpty()) {
                    item { Text("Top Reacted Messages", style = MaterialTheme.typography.titleLarge) }
                    items(topMessages) { TopReactedMessageRow(it) }
                }
                item { Text("Rankings", style = MaterialTheme.typography.titleLarge) }
                if (ranked.isEmpty()) item { Text("No participants yet.") }
                itemsIndexed(ranked, key = { _, entry -> entry.participantKey }) { _, entry ->
                    RankedRow(period.rank(entry), entry.displayName, "${screenNumber(period.count(entry))} reacts")
                }
            }
        }
    }
}

@Composable
private fun TopReactedMessageRow(message: GroupReactionTopMessage) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically) {
            val author = message.displayName.ifBlank { message.linkedUsername }.ifBlank { "Unknown author" }
            Text("$author: ${message.snippet}", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            NeonLabel("${screenNumber(message.reacts)} reacts", NeonCyan)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CrownResults(board: ReactionLeaderboard) {
    val payout = board.yesterdayPayout
    val previousDate = parseScreenInstant(board.nextResetAt)?.atZone(cairoZone)?.toLocalDate()?.minusDays(2)?.toString()
    val title = if (payout != null && previousDate != null && payout.dateKey != previousDate) {
        "Latest Winner - ${payout.dateKey}"
    } else {
        "Yesterday's Winner"
    }
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonAmber, animateSheen = false) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            val winners = payout?.winners.orEmpty().filter { it.rank == 1 }
            if (winners.isEmpty()) Text("No crown recorded.", style = MaterialTheme.typography.bodyMedium)
            winners.forEach { winner ->
                Column {
                    Text(winner.displayName, color = NeonAmber, style = MaterialTheme.typography.titleMedium)
                    val award = if (winner.paid) "${screenNumber(winner.coinsAwarded)} coins awarded"
                    else "${screenNumber(winner.coinsAwarded)} coins unpaid"
                    Text("${screenNumber(winner.reacts)} reacts · $award", style = MaterialTheme.typography.bodySmall)
                }
            }
            Text("Today’s prizes", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                repeat(3) { index ->
                    val coins = board.dailyPrizes.getOrNull(index) ?: 0.0
                    NeonLabel("#${index + 1} · ${screenNumber(coins)} coins", podiumColors[index])
                }
            }
        }
    }
}

@Composable
private fun ReactionPodium(
    podium: Map<Int, List<ReactionEntry>>,
    period: ReactionPeriod,
    animate: Boolean,
    onImpact: () -> Unit
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Podium", style = MaterialTheme.typography.titleLarge)
        BamCardSlam(trigger = period.takeIf { animate }, modifier = Modifier.fillMaxWidth(),
            impactColor = NeonAmber, onImpact = onImpact) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((rank, entries) in podium) {
                    val accent = podiumColors[rank - 1]
                    Surface(
                        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(13.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant, border = BorderStroke(1.dp, accent)
                    ) {
                        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            NeonLabel("#$rank", accent)
                            Column(Modifier.weight(1f)) {
                                entries.forEach { Text(it.displayName, style = MaterialTheme.typography.titleSmall) }
                            }
                            Text("${screenNumber(period.count(entries.first()))} reacts", color = accent)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun PlayersBoard(
    repository: RpsRepository,
    server: String,
    scope: PlayerScope,
    sort: PlayerSort,
    onScope: (PlayerScope) -> Unit,
    onSort: (PlayerSort) -> Unit
) {
    var players by remember(server, scope, sort) { mutableStateOf<List<LeaderboardEntry>?>(null) }
    var pending by remember(server, scope, sort) { mutableStateOf(true) }
    var failure by remember(server, scope, sort) { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    LaunchedEffect(repository, server, scope, sort, refresh) {
        pending = true
        screenRequest { repository.read { getLeaderboard(scope.query, sort.query) } }
            .onSuccess {
                players = it
                failure = null
            }
            .onFailure { failure = it.screenMessage("Couldn’t load player rankings.") }
        pending = false
    }

    val results = players
    PullToRefreshBox(isRefreshing = pending, onRefresh = { if (!pending) refresh++ },
        modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = boardPadding, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                BoardHeader("Players", pending) { refresh++ }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PlayerScope.entries.forEach {
                        FilterChip(selected = scope == it, onClick = { onScope(it) }, label = { Text(it.label) })
                    }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PlayerSort.entries.forEach {
                        FilterChip(selected = sort == it, onClick = { onSort(it) }, label = { Text(it.label) })
                    }
                }
                failure?.let { ScreenError(it) }
            }
            if (results == null && pending) item { BoardLoading() }
            if (results?.isEmpty() == true) item { Text("No players in this scope.") }
            itemsIndexed(results.orEmpty(), key = { _, player -> player.id }) { index, player ->
                PlayerRow(index + 1, player)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PlayerRow(rank: Int, player: LeaderboardEntry) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top) {
            Text("#$rank", color = podiumColors.getOrElse(rank - 1) { MaterialTheme.colorScheme.onSurfaceVariant })
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(player.username, style = MaterialTheme.typography.titleMedium)
                    if (player.isBot) NeonLabel("BOT", NeonCyan)
                    if (player.winStreak >= 3) NeonLabel("HOT x${player.winStreak}", NeonPink)
                }
                Text("${screenNumber(player.balance)} coins", color = NeonAmber)
                Text("${screenNumber(player.betsWon)} wins · ${screenNumber(player.achievementsCount)} achievements",
                    color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ArcadeBoards(repository: RpsRepository, server: String) {
    var board by remember(server) { mutableStateOf<GameLeaderboard?>(null) }
    var pending by remember { mutableStateOf(true) }
    var failure by remember(server) { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    LaunchedEffect(repository, server, refresh) {
        pending = true
        screenRequest { repository.read { getGameLeaderboard() } }
            .onSuccess {
                board = it
                failure = null
            }
            .onFailure { failure = it.screenMessage("Couldn’t load arcade boards.") }
        pending = false
    }

    val result = board
    PullToRefreshBox(isRefreshing = pending, onRefresh = { if (!pending) refresh++ },
        modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = boardPadding, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                BoardHeader("Arcade", pending) { refresh++ }
                failure?.let { ScreenError(it) }
            }
            if (result == null && pending) item { BoardLoading() }
            if (result != null) {
                arcadeBoard("RPS Arena", result.rps) {
                    val wins = "${screenNumber(it.wins)} wins"
                    it.games?.let { games -> "$wins · ${screenNumber(games)} games" } ?: wins
                }
                arcadeBoard("Puzzle Rush", result.puzzleRush) { "${screenNumber(it.wins)} solves" }
            }
        }
    }
}

private fun LazyListScope.arcadeBoard(title: String, entries: List<GameLeaderboardEntry>, score: (GameLeaderboardEntry) -> String) {
    item("$title-heading") { Text(title, style = MaterialTheme.typography.titleLarge) }
    if (entries.isEmpty()) item("$title-empty") { Text("No scores yet.") }
    itemsIndexed(entries, key = { index, _ -> "$title-$index" }) { index, entry ->
        RankedRow(index + 1, entry.username, score(entry))
    }
}

@Composable
private fun RankedRow(rank: Int, name: String, score: String) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text("#$rank", color = podiumColors.getOrElse(rank - 1) { MaterialTheme.colorScheme.onSurfaceVariant })
            Text(name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
            Text(score, color = NeonCyan, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun BoardHeader(title: String, pending: Boolean, onRefresh: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        IconActionChip(Icons.Filled.Refresh, "Reload rankings", onRefresh, enabled = !pending)
    }
}

@Composable
private fun BoardLoading() {
    CircularProgressIndicator(Modifier.padding(12.dp))
}

@Composable
internal fun CairoResetCountdown(nextResetAt: String) {
    val reset = remember(nextResetAt) { parseScreenInstant(nextResetAt) } ?: return
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val remaining by produceState(secondsUntil(reset), reset, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            do {
                value = secondsUntil(reset)
                if (value > 0) delay(1_000)
            } while (value > 0)
        }
    }
    val text = if (remaining == 0L) {
        "Cairo midnight reached"
    } else {
        val clock = String.format(Locale.ROOT, "%02d:%02d:%02d", remaining / 3600, remaining / 60 % 60, remaining % 60)
        "Cairo midnight in $clock"
    }
    Text(text, color = NeonCyan, style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"))
}

private fun secondsUntil(reset: Instant): Long =
    ((reset.toEpochMilli() - System.currentTimeMillis() + 999) / 1_000).coerceAtLeast(0)
