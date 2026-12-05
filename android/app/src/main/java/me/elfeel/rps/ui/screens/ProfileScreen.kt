package me.elfeel.rps.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.PieChart
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import me.elfeel.rps.data.AchievementItem
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.TaskClaimRequest
import me.elfeel.rps.data.TaskItem
import me.elfeel.rps.data.UserStats
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.components.RollingCoinCounter
import me.elfeel.rps.ui.theme.LocalReducedMotion
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald
import me.elfeel.rps.ui.theme.NeonPink
import java.time.Instant

private val taskTypes = listOf("daily" to "Daily", "weekly" to "Weekly", "bonus" to "Bonus")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(repository: RpsRepository) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val server by repository.serverUrl.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val sound = LocalSoundHaptics.current
    val userId = stats?.userId
    var tasks by remember(server) { mutableStateOf<List<TaskItem>?>(null) }
    var achievements by remember(server) { mutableStateOf<List<AchievementItem>>(emptyList()) }
    var refresh by remember { mutableIntStateOf(0) }
    var refreshing by remember(server) { mutableStateOf(true) }
    var tasksError by remember(server) { mutableStateOf<String?>(null) }
    var achievementsError by remember(server) { mutableStateOf<String?>(null) }
    var statsError by remember(server) { mutableStateOf<String?>(null) }
    var claimingTask by remember { mutableStateOf<String?>(null) }
    var claimedLocally by remember(server, userId) { mutableStateOf<Set<String>>(emptySet()) }
    var failedTask by remember { mutableStateOf<Pair<String, String>?>(null) }
    var reward by remember { mutableStateOf<ScreenReward?>(null) }
    var replayTutorial by rememberSaveable(server) { mutableStateOf(false) }

    LaunchedEffect(repository, server, refresh) {
        refreshing = true
        try {
            coroutineScope {
                launch {
                    screenRequest { repository.refreshUserStats() }
                        .onSuccess { statsError = null }
                        .onFailure { statsError = it.screenMessage("Couldn’t load player stats.") }
                }
                launch {
                    screenRequest { repository.read { getTasks() } }
                        .onSuccess {
                            tasks = it.tasks
                            tasksError = null
                        }
                        .onFailure { tasksError = it.screenMessage("Couldn’t load tasks.") }
                }
                launch {
                    screenRequest { repository.read { getAchievements() } }
                        .onSuccess {
                            achievements = it
                            achievementsError = null
                        }
                        .onFailure { achievementsError = it.screenMessage("Couldn’t load achievements.") }
                }
            }
        } finally {
            refreshing = false
        }
    }

    fun claim(task: TaskItem) {
        if (claimingTask != null || task.id in claimedLocally) return
        claimingTask = task.id
        failedTask = null
        scope.launch {
            try {
                screenRequest {
                    repository.mutate(refreshBalanceWhenMissing = true) {
                        completeTask(TaskClaimRequest(task.id))
                    }
                }.onSuccess {
                    claimedLocally = claimedLocally + task.id
                    sound?.coinCascade()
                    reward = ScreenReward(task.id, "Reward claimed  +${screenNumber(it.reward)} coins")
                    refresh++
                    launch { screenRequest { repository.refreshFeed() } }
                }.onFailure {
                    failedTask = task.id to it.screenMessage("Couldn’t claim this reward.")
                }
            } finally {
                claimingTask = null
            }
        }
    }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = { if (!refreshing) refresh++ },
        modifier = Modifier.fillMaxSize()
    ) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Profile", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall)
                    IconActionChip(Icons.Filled.Refresh, "Reload profile", { refresh++ }, enabled = !refreshing)
                }
                statsError?.let { ScreenError(it) }
            }
            item {
                val player = stats
                if (player != null) PlayerStatCard(player)
            }
            item {
                Text("Tasks", style = MaterialTheme.typography.titleLarge)
                tasksError?.let { ScreenError(it) }
            }
            val now = Instant.now()
            val active = tasks.orEmpty().filter {
                userId !in it.completedBy && it.id !in claimedLocally &&
                    (it.expiresAt?.let(::parseScreenInstant)?.isAfter(now) != false)
            }
            if (tasks != null && active.isEmpty()) item { Text("No active tasks.") }
            for ((type, label) in taskTypes) {
                val group = active.filter { it.type == type }
                if (group.isEmpty()) continue
                item("category-$type") { Text("$label Tasks", style = MaterialTheme.typography.titleMedium) }
                items(group, key = { "task-${it.id}" }) { task ->
                    val player = stats
                    val progress = player?.taskProgress(task.goalType)
                    ProfileTaskCard(task, progress, canClaim = player != null && claimingTask == null,
                        claiming = claimingTask == task.id,
                        error = failedTask?.takeIf { it.first == task.id }?.second,
                        onClaim = { claim(task) })
                }
            }
            item {
                val player = stats
                val unlocked = player?.unlockedAchievements(achievements).orEmpty()
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ProfileSectionTitle(Icons.Filled.EmojiEvents, "Achievements", NeonAmber)
                    achievementsError?.let { ScreenError(it) }
                    ProfileCollection(unlocked, "No achievements unlocked yet.", NeonAmber)
                    ProfileSectionTitle(Icons.Filled.AutoAwesome, "Badges", NeonCyan)
                    ProfileCollection(player?.badges.orEmpty().mapNotNull { it.displayLabel("name") }.distinct(),
                        "No badges earned yet.", NeonCyan)
                }
            }
            item {
                Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (stats?.onboardingCompleted == true || stats?.starterPackClaimed == true) {
                            OutlinedButton(onClick = { replayTutorial = true }) {
                                Icon(Icons.Filled.PlayArrow, null, Modifier.padding(end = 6.dp).size(20.dp))
                                Text("Replay Tutorial")
                            }
                        }
                        Text("Server URL", style = MaterialTheme.typography.titleMedium)
                        SelectionContainer {
                            Text(server, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        OutlinedButton(onClick = { repository.signOut() }, enabled = claimingTask == null) {
                            Text("Sign Out")
                        }
                    }
                }
            }
        }
        RewardFlash(reward, Modifier.align(Alignment.BottomCenter)) { reward = null }
    }
    if (replayTutorial) {
        Dialog(
            onDismissRequest = { replayTutorial = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(Modifier.fillMaxSize()) {
                OnboardingScreen(repository, replay = true) { replayTutorial = false }
            }
        }
    }
}

@Composable
private fun PlayerStatCard(player: UserStats) {
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonCyan) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(player.username, style = MaterialTheme.typography.headlineSmall)
            RollingCoinCounter(player.balance)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                ProfileStreak(Modifier.weight(1f), Icons.Filled.LocalFireDepartment, "Win streak", player.winStreak, NeonPink)
                ProfileStreak(Modifier.weight(1f), Icons.Filled.EmojiEvents, "Best streak", player.bestWinStreak, NeonAmber)
                ProfileStreak(Modifier.weight(1f), Icons.Filled.PieChart, "Puzzle streak", player.puzzleStreak, NeonCyan)
            }
            val metrics = listOf(
                "Bets placed / won" to "${screenNumber(player.betsPlaced)} / ${screenNumber(player.betsWon)}",
                "Casino plays / wins" to "${screenNumber(player.casinoPlays)} / ${screenNumber(player.casinoWins)}",
                "Minefield plays / wins" to "${screenNumber(player.minefieldPlays)} / ${screenNumber(player.minefieldWins)}",
                "RPS plays / wins" to "${screenNumber(player.rpsPlays)} / ${screenNumber(player.rpsWins)}",
                "Market trades" to screenNumber(player.marketTrades),
                "Prestige" to "Level ${player.prestigeLevel} · ×${screenNumber(player.prestigeMultiplier)}"
            )
            metrics.chunked(2).forEach { pair ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    pair.forEach { (label, value) ->
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                style = MaterialTheme.typography.labelMedium)
                            Text(value, style = MaterialTheme.typography.titleSmall)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileStreak(modifier: Modifier, icon: ImageVector, label: String, value: Int, accent: Color) {
    Surface(modifier, shape = RoundedCornerShape(10.dp), color = accent.copy(alpha = .12f)) {
        Column(Modifier.padding(horizontal = 4.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(icon, null, Modifier.size(18.dp), tint = accent)
                Text(screenNumber(value), style = MaterialTheme.typography.titleMedium)
            }
            Text(label, style = MaterialTheme.typography.labelSmall)
        }
    }
}

@Composable
private fun ProfileSectionTitle(icon: ImageVector, label: String, accent: Color) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, null, Modifier.size(19.dp), tint = accent)
        Text(label, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun ProfileTaskCard(
    task: TaskItem,
    progress: Double?,
    canClaim: Boolean,
    claiming: Boolean,
    error: String?,
    onClaim: () -> Unit
) {
    val ready = progress != null && progress >= task.goalAmount
    val goal = task.goalAmount.coerceAtLeast(1.0)
    val submittedProgress = progress?.coerceIn(0.0, goal)
    val reduceMotion = LocalReducedMotion.current
    val target = ((submittedProgress ?: 0.0) / goal).toFloat()
    val fraction = remember { Animatable(if (reduceMotion) target else 0f) }
    LaunchedEffect(target, reduceMotion) {
        if (reduceMotion) fraction.snapTo(target) else fraction.animateTo(target, tween(360))
    }
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Text(task.title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                NeonLabel("Base · ${screenNumber(task.reward)} coins", NeonAmber)
            }
            if (task.description.isNotBlank()) Text(task.description, style = MaterialTheme.typography.bodyMedium)
            if (submittedProgress != null) {
                LinearProgressIndicator(progress = { fraction.value }, modifier = Modifier.fillMaxWidth(),
                    color = if (ready) NeonEmerald else NeonCyan)
                Text("${screenNumber(submittedProgress)} / ${screenNumber(task.goalAmount)}",
                    style = MaterialTheme.typography.labelMedium)
            }
            error?.let { ScreenError(it) }
            Button(onClick = onClaim, enabled = canClaim && (ready || progress == null)) {
                Text(if (claiming) "Claiming…" else "Claim")
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProfileCollection(labels: List<String>, empty: String, accent: Color) {
    if (labels.isEmpty()) {
        Text(empty, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
    } else {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            labels.forEach { NeonLabel(it, accent) }
        }
    }
}

private fun UserStats.unlockedAchievements(catalogue: List<AchievementItem>): List<String> {
    val titles = catalogue.associate { it.id to it.title }
    val claimed = claimedAchievements.mapNotNull { entry ->
        when (entry) {
            is JsonPrimitive -> titles[entry.contentOrNull]
            is JsonObject -> entry.displayLabel("title")
            else -> null
        }
    }
    return (claimed + catalogue.filter { userId in it.claimedBy }.map { it.title }).distinct()
}

private fun JsonElement.displayLabel(name: String): String? =
    when (this) {
        is JsonPrimitive -> contentOrNull
        is JsonObject -> (get(name) as? JsonPrimitive)?.contentOrNull
        else -> null
    }?.takeIf(String::isNotBlank)

private fun UserStats.taskProgress(goal: String): Double? = when (goal) {
    "betsPlaced" -> betsPlaced.toDouble()
    "betsWon" -> betsWon.toDouble()
    "storePurchases" -> storePurchases.toDouble()
    "logins" -> logins.toDouble()
    "tasksCompleted" -> tasksCompleted.toDouble()
    "minefieldPlays" -> minefieldPlays.toDouble()
    "minefieldWins" -> minefieldWins.toDouble()
    "puzzleSolves" -> puzzleSolves.toDouble()
    "casinoPlays" -> casinoPlays.toDouble()
    "casinoWins" -> casinoWins.toDouble()
    "rpsPlays" -> rpsPlays.toDouble()
    "rpsWins" -> rpsWins.toDouble()
    "slotsPlays" -> slotsPlays.toDouble()
    "slotsWins" -> slotsWins.toDouble()
    "itemsOwned" -> inventory.sumOf { it.quantity.toDouble() }
    "marketTrades" -> marketTrades.toDouble()
    "dividendsClaimed" -> dividendsClaimed.toDouble()
    "portfolioPositions" -> portfolio.count { it.quantity > 0 }.toDouble()
    "portfolioQuantity" -> portfolio.sumOf { it.quantity }
    "prestigeLevel" -> prestigeLevel.toDouble()
    "balance" -> balance
    else -> null
}
