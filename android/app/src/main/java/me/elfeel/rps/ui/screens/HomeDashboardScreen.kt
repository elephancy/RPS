package me.elfeel.rps.ui.screens

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.elfeel.rps.RpsRoute
import me.elfeel.rps.data.FeedItem
import me.elfeel.rps.data.ReactionLeaderboard
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.TransferRequest
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.audio.SoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.theme.LocalReducedMotion
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald
import me.elfeel.rps.ui.theme.NeonPink
import java.text.NumberFormat
import java.time.Instant
import kotlin.math.floor

private data class ArenaTile(val title: String, val route: String, val accent: Color, val icon: ImageVector)
internal data class ScreenReward(val id: String, val message: String)

private val arenaTiles = listOf(
    ArenaTile("Casino", RpsRoute.CASINO, NeonAmber, Icons.Filled.Casino),
    ArenaTile("Mines", RpsRoute.MINEFIELD, NeonEmerald, Icons.Filled.Diamond),
    ArenaTile("Visual Puzzles", RpsRoute.PUZZLES, NeonCyan, Icons.Filled.GridView),
    ArenaTile("Packs", RpsRoute.ECONOMY, NeonPink, Icons.Filled.AutoAwesome),
    ArenaTile("Market", RpsRoute.MARKET, NeonCyan, Icons.AutoMirrored.Filled.TrendingUp),
    ArenaTile("Bets", RpsRoute.BETS, NeonPink, Icons.Filled.ConfirmationNumber),
    ArenaTile("Store", RpsRoute.STORE, NeonAmber, Icons.Filled.Storefront)
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun HomeDashboardScreen(repository: RpsRepository, onNavigate: (String) -> Unit) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val feed by repository.feedState.collectAsStateWithLifecycle()
    val server by repository.serverUrl.collectAsStateWithLifecycle()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val sound = LocalSoundHaptics.current
    val scope = rememberCoroutineScope()
    var crown by remember(server) { mutableStateOf<ReactionLeaderboard?>(null) }
    var refreshRequest by remember { mutableIntStateOf(0) }
    var refreshing by remember { mutableStateOf(false) }
    var refreshError by remember { mutableStateOf<String?>(null) }
    var crownError by remember { mutableStateOf<String?>(null) }
    var claimingBailout by remember { mutableStateOf(false) }
    var bailoutError by remember { mutableStateOf<String?>(null) }
    var bailoutResetAt by rememberSaveable(server, stats?.userId) { mutableStateOf<String?>(null) }
    var showTransfer by rememberSaveable { mutableStateOf(false) }
    var transferMessage by remember { mutableStateOf<String?>(null) }
    var reward by remember { mutableStateOf<ScreenReward?>(null) }
    val badges = feed?.badges
    val bailoutEligible = stats != null && bailoutResetAt == null && badges?.canBailout == true

    LaunchedEffect(repository, server, lifecycle, refreshRequest) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            try {
                if (refreshRequest > 0) {
                    refreshing = true
                    refreshError = null
                    coroutineScope {
                        val account = async { screenRequest { repository.refreshUserStats() } }
                        val activity = async { screenRequest { repository.refreshFeed() } }
                        refreshError = (account.await().exceptionOrNull() ?: activity.await().exceptionOrNull())
                            ?.screenMessage("Couldn’t refresh your dashboard.")
                    }
                }
                while (isActive) {
                    screenRequest { repository.read { getReactionLeaderboard() } }
                        .onSuccess {
                            crown = it
                            crownError = null
                        }
                        .onFailure { crownError = it.screenMessage("Couldn’t load the reaction crown.") }
                    refreshing = false
                    delay(60_000)
                }
            } finally {
                refreshing = false
            }
        }
    }

    LaunchedEffect(bailoutResetAt) {
        val reset = bailoutResetAt?.let(::parseScreenInstant) ?: return@LaunchedEffect
        delay((reset.toEpochMilli() - System.currentTimeMillis()).coerceAtLeast(0))
        bailoutResetAt = null
        bailoutError = null
    }

    fun claimBailout() {
        if (claimingBailout) return
        claimingBailout = true
        bailoutError = null
        scope.launch {
            try {
                screenRequest { repository.claimBailout() }
                    .onSuccess {
                        bailoutResetAt = it.nextBailoutAt
                        sound?.playRewardFanfare()
                        reward = ScreenReward(it.nextBailoutAt, "Broke Bailout  +${screenNumber(it.credited)} coins")
                    }
                    .onFailure {
                        bailoutResetAt = (it as? RpsApiException)?.details?.nextBailoutAt
                        bailoutError = it.screenMessage("Couldn’t claim the bailout.")
                    }
                if (bailoutError == null) screenRequest { repository.refreshFeed() }
            } finally {
                claimingBailout = false
            }
        }
    }

    Box(Modifier.fillMaxSize()) {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { if (!refreshing) refreshRequest++ },
            modifier = Modifier.fillMaxSize()
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(stats?.username ?: "Player", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall,
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                        IconActionChip(Icons.AutoMirrored.Filled.Send, "Coin transfer", { showTransfer = true },
                            enabled = stats != null, tint = NeonCyan)
                        if (refreshError != null || crownError != null) {
                            IconActionChip(Icons.Filled.Refresh, "Reload dashboard", { refreshRequest++ }, enabled = !refreshing)
                        }
                    }
                    refreshError?.let { ScreenError(it) }
                    transferMessage?.let {
                        Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            color = NeonEmerald, style = MaterialTheme.typography.bodySmall)
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (bailoutEligible || claimingBailout) {
                            BailoutPill(claimingBailout, ::claimBailout)
                        }
                        badges?.let {
                            if (it.readySpinners > 0) {
                                OutlinedButton(onClick = { onNavigate(RpsRoute.GAMES) }, contentPadding = PaddingValues(horizontal = 10.dp)) {
                                    Icon(Icons.Filled.Casino, null, Modifier.size(16.dp))
                                    Text("  ${it.readySpinners} ready", style = MaterialTheme.typography.labelMedium)
                                }
                            }
                            if (it.readyTasks > 0) {
                                OutlinedButton(onClick = { onNavigate(RpsRoute.PROFILE) }, contentPadding = PaddingValues(horizontal = 10.dp)) {
                                    Icon(Icons.Filled.TaskAlt, null, Modifier.size(16.dp))
                                    Text("  ${it.readyTasks} tasks", style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }
                    bailoutError?.let { ScreenError(it) }
                }
                item { CrownPreview(crown, crownError) { onNavigate(RpsRoute.LEADERBOARD) } }
                item { Text("Quick Arena", style = MaterialTheme.typography.titleMedium) }
                items(arenaTiles.chunked(3), key = { it.first().route }) { tiles ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        tiles.forEach { tile ->
                            ArenaLaunchTile(tile, Modifier.weight(1f)) {
                                sound?.wheelTick()
                                onNavigate(tile.route)
                            }
                        }
                        repeat(3 - tiles.size) { Box(Modifier.weight(1f)) }
                    }
                }
                item {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Box(Modifier.size(6.dp).background(NeonEmerald, RoundedCornerShape(50)))
                        Text("Live Activity", style = MaterialTheme.typography.titleMedium)
                    }
                }
                item {
                    val activity = feed?.items.orEmpty()
                    if (activity.isEmpty()) {
                        Text(if (feed == null) "Waiting for activity..." else "No recent activity.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodySmall)
                    } else {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            itemsIndexed(activity, key = { index, event -> event.id ?: "activity-$index" }) { _, event ->
                                ActivityTickerRow(event, Modifier.fillParentMaxWidth(.88f))
                            }
                        }
                    }
                }
            }
        }
        RewardFlash(reward, Modifier.align(Alignment.BottomCenter)) { reward = null }
    }

    if (showTransfer) {
        SendCoinsSheet(repository, stats?.username, stats?.balance, onDismiss = { showTransfer = false }) {
            transferMessage = it
            showTransfer = false
        }
    }
}

@Composable
private fun BailoutPill(claiming: Boolean, onClaim: () -> Unit) {
    val reduced = LocalReducedMotion.current
    val glow = remember { Animatable(.2f) }
    LaunchedEffect(reduced, claiming) {
        glow.snapTo(.2f)
        if (!reduced && !claiming) {
            while (isActive) {
                glow.animateTo(.65f, tween(900))
                glow.animateTo(.2f, tween(900))
            }
        }
    }
    Button(onClick = onClaim, enabled = !claiming,
        modifier = Modifier.graphicsLayer {
            shadowElevation = if (reduced || claiming) 0f else (3f + glow.value * 8f).dp.toPx()
            shape = RoundedCornerShape(50)
            ambientShadowColor = NeonAmber
            spotShadowColor = NeonAmber
        },
        contentPadding = PaddingValues(horizontal = 12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = NeonAmber, contentColor = Color(0xFF211705))) {
        Icon(Icons.Filled.Bolt, null, Modifier.size(18.dp))
        Text(if (claiming) "Claiming..." else "Bailout +250", style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
private fun CrownPreview(crown: ReactionLeaderboard?, error: String?, onOpen: () -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp),
        color = NeonPink.copy(alpha = .07f), border = BorderStroke(1.dp, NeonPink.copy(alpha = .22f))) {
        Row(Modifier.clickable(role = Role.Button, onClickLabel = "Open reaction rankings", onClick = onOpen)
            .padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.EmojiEvents, null, Modifier.size(30.dp), tint = NeonAmber)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Reaction Crown", style = MaterialTheme.typography.titleMedium)
                if (crown != null) {
                    val leaders = remember(crown) { crown.entries.filter { it.rankToday == 1 && it.todayReacts > 0 } }
                    Text(if (leaders.isEmpty()) "The crown is waiting" else leaders.joinToString { it.displayName },
                        color = NeonAmber, style = MaterialTheme.typography.titleSmall,
                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text("${screenNumber(crown.dailyPrizes.sum())} coin prize pool", style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    CairoResetCountdown(crown.nextResetAt)
                } else if (error == null) {
                    Text("Loading today's crown...", style = MaterialTheme.typography.bodySmall)
                }
                error?.let { ScreenError(it) }
            }
            Icon(Icons.AutoMirrored.Filled.ArrowForward, null, Modifier.size(18.dp), tint = NeonPink)
        }
    }
}

@Composable
private fun ArenaLaunchTile(tile: ArenaTile, modifier: Modifier, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && !LocalReducedMotion.current) 0.96f else 1f,
        animationSpec = if (LocalReducedMotion.current) snap() else spring(),
        label = "Arena tile press"
    )
    Surface(
        modifier = modifier.graphicsLayer {
            scaleX = scale
            scaleY = scale
        },
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant,
        border = BorderStroke(1.dp, tile.accent.copy(alpha = 0.2f))
    ) {
        Column(
            Modifier.fillMaxWidth().heightIn(min = 84.dp)
                .clickable(interactionSource = interaction, indication = null, role = Role.Button, onClick = onClick)
                .padding(horizontal = 6.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterVertically)
        ) {
            Icon(tile.icon, null, Modifier.size(25.dp), tint = tile.accent)
            Text(tile.title, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold,
                style = MaterialTheme.typography.labelMedium, maxLines = 1)
        }
    }
}

@Composable
private fun ActivityTickerRow(event: FeedItem, modifier: Modifier = Modifier) {
    val (label, accent) = when (event.type) {
        "reaction_crown" -> "Crown" to NeonAmber
        "bailout" -> "Bailout" to NeonEmerald
        "bet_opened", "bet_settled" -> "Bet" to NeonCyan
        "big_win" -> "Big Win" to NeonPink
        else -> "Activity" to NeonCyan
    }
    Surface(modifier, shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Row(Modifier.padding(10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            NeonLabel(label, accent)
            Column(Modifier.weight(1f)) {
                Text(event.title, style = MaterialTheme.typography.titleSmall)
                val detail = listOfNotNull(event.actor, event.detail).filter(String::isNotBlank).joinToString(" · ")
                if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            event.amount?.let { Text(screenNumber(it), color = accent, style = MaterialTheme.typography.labelLarge) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SendCoinsSheet(
    repository: RpsRepository,
    username: String?,
    balance: Double?,
    onDismiss: () -> Unit,
    onSent: (String) -> Unit
) {
    var recipient by rememberSaveable { mutableStateOf("") }
    var amountText by rememberSaveable { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val amount = amountText.trim().toLongOrNull()?.takeIf { it in 2..9_007_199_254_740_991L }
    val recipientName = recipient.trim()
    val selfTransfer = recipientName.equals(username, ignoreCase = true)
    val insufficient = amount != null && balance != null && amount.toDouble() > balance
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { !sending || it != SheetValue.Hidden }
    )

    ModalBottomSheet(onDismissRequest = { if (!sending) onDismiss() }, sheetState = sheetState) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Send Coins", style = MaterialTheme.typography.headlineSmall)
            OutlinedTextField(recipient, {
                recipient = it
                error = null
            }, Modifier.fillMaxWidth(),
                enabled = !sending, label = { Text("Recipient username") }, singleLine = true,
                isError = recipientName.isNotEmpty() && selfTransfer)
            OutlinedTextField(amountText, {
                amountText = it
                error = null
            }, Modifier.fillMaxWidth(),
                enabled = !sending, label = { Text("Coins to send") }, singleLine = true, isError = insufficient,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            val validation = when {
                selfTransfer -> "Enter another player’s username."
                insufficient -> "Your balance is too low for this transfer."
                amount == null && amountText.isNotBlank() -> "Enter a whole amount of at least 2 coins."
                else -> null
            }
            (error ?: validation)?.let { ScreenError(it) }
            val received = amount?.let { floor(it.toDouble() * 0.95) }
            Text(
                if (received == null) "The recipient receives 95%, rounded down."
                else "Recipient receives ${screenNumber(received)} coins after fees.",
                style = MaterialTheme.typography.bodySmall
            )
            Button(
                modifier = Modifier.fillMaxWidth(),
                enabled = !sending && amount != null && recipientName.isNotBlank() && validation == null,
                onClick = {
                    if (!sending && amount != null) {
                        sending = true
                        error = null
                        scope.launch {
                            try {
                                screenRequest { repository.mutate { sendMoney(TransferRequest(recipientName, amount.toDouble())) } }
                                    .onSuccess { onSent("Sent ${screenNumber(amount)} coins to $recipientName.") }
                                    .onFailure { error = it.screenMessage("Couldn’t send coins.") }
                            } finally {
                                sending = false
                            }
                        }
                    }
                }
            ) { Text(if (sending) "Sending…" else "Send Coins") }
        }
    }
}

@Composable
internal fun NeonLabel(text: String, accent: Color, modifier: Modifier = Modifier) {
    Surface(modifier, shape = RoundedCornerShape(12.dp), color = accent.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, accent.copy(alpha = 0.42f))) {
        Text(text, Modifier.padding(horizontal = 8.dp, vertical = 4.dp), color = accent,
            style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
internal fun ScreenError(text: String) {
    Text(text, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
}

@Composable
internal fun RewardFlash(reward: ScreenReward?, modifier: Modifier = Modifier, onFinished: () -> Unit) {
    if (reward == null) return
    LaunchedEffect(reward.id) {
        delay(3_200)
        onFinished()
    }
    BamCardSlam(trigger = reward.id, modifier = modifier.padding(12.dp), impactColor = NeonAmber) {
        Surface(modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.tertiaryContainer,
            border = BorderStroke(1.dp, NeonAmber)) {
            Text(reward.message, Modifier.padding(horizontal = 16.dp, vertical = 12.dp), color = NeonAmber,
                style = MaterialTheme.typography.titleMedium)
        }
    }
}

internal suspend fun <T> screenRequest(block: suspend () -> T): Result<T> = try {
    Result.success(block())
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (failure: Exception) {
    Result.failure(failure)
}

internal fun Throwable.screenMessage(fallback: String): String =
    (this as? RpsApiException)?.message?.takeIf(String::isNotBlank) ?: fallback

internal fun screenNumber(value: Number): String =
    NumberFormat.getNumberInstance().apply { maximumFractionDigits = 2 }.format(value)

internal fun parseScreenInstant(raw: String): Instant? = try {
    Instant.parse(raw)
} catch (_: java.time.format.DateTimeParseException) {
    null
}

// The existing coin cascade cue is the ascending reward fanfare.
internal fun SoundHaptics.playRewardFanfare() = coinCascade()
