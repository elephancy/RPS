package me.elfeel.rps.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ShowChart
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import me.elfeel.rps.RpsRoute
import me.elfeel.rps.data.GameProgress
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.SpinnerResponse
import me.elfeel.rps.data.SpinnerTier
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.HeraldicBadgeArt
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*
import java.util.Locale

private data class LobbyGame(
    val title: String, val tag: String, val icon: ImageVector, val accent: Color, val route: String
)

private val LobbyGames = listOf(
    LobbyGame("Casino Floor", "10 Games · Up to 248x", Icons.Filled.Casino, NeonPink, RpsRoute.CASINO),
    LobbyGame("Minefield", "Gem Ladder", Icons.Filled.Diamond, NeonEmerald, RpsRoute.MINEFIELD),
    LobbyGame("Visual Puzzles", "Infinite · 4 Modes", Icons.Filled.Extension, NeonCyan, RpsRoute.PUZZLES),
    LobbyGame("RPS Duels", "Bots & PvP", Icons.Filled.SportsMma, NeonAmber, RpsRoute.RPS),
    LobbyGame("Member Packs", "Stock Drops", Icons.Filled.Inventory2, Color(0xFFB7A0FF), RpsRoute.ECONOMY),
    LobbyGame("Live Bets", "Daily Markets", Icons.AutoMirrored.Filled.ShowChart, NeonPink, RpsRoute.BETS)
)

@Composable
fun MoreGamesScreen(repository: RpsRepository, onNavigate: (String) -> Unit) {
    val feed by repository.feedState.collectAsStateWithLifecycle()
    val action = rememberArcadeAction()
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val lobbyScroll = rememberScrollState()
    val spinnerScroll = rememberScrollState()
    var spinningDesk by rememberSaveable { mutableStateOf(false) }
    var tier by rememberSaveable { mutableStateOf(SpinnerTier.HOURLY) }
    var progress by remember { mutableStateOf<GameProgress?>(null) }
    var statusError by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val cooldowns = remember { mutableStateMapOf<String, String>() }
    val rotation = remember(tier) { Animatable(0f) }
    var prize by remember(tier) { mutableStateOf<SpinnerResponse?>(null) }
    var wheelOptions by remember(tier) { mutableStateOf<List<Double>?>(null) }

    fun remaining(item: SpinnerTier): Long {
        val next = cooldowns[item.path] ?: progress?.cooldowns?.get(item.path)
        return (epoch(next) ?: 0L) - now
    }

    BackHandler(enabled = spinningDesk) { spinningDesk = false }
    LaunchedEffect(repository, spinningDesk) {
        now = System.currentTimeMillis()
        while (spinningDesk) {
            delay(1_000)
            now = System.currentTimeMillis()
        }
    }
    LaunchedEffect(repository, spinningDesk, reload) {
        if (!spinningDesk) return@LaunchedEffect
        try {
            progress = repository.read { getGameProgress() }
            statusError = null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            statusError = failure.arcadeMessage()
        }
    }

    if (!spinningDesk) {
        val ready = if (progress == null) feed?.badges?.readySpinners ?: 0
        else SpinnerTier.entries.count { remaining(it) <= 0L }
        ArcadePage(lobbyScroll) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { ArcadeTitle("Arena") }
                IconActionChip(Icons.Filled.Cached, "Prize wheels", { spinningDesk = true },
                    showBadge = ready > 0, tint = NeonAmber)
            }
            CasinoHero { game ->
                if (game != null) queueCasinoTable(repository, game)
                onNavigate(RpsRoute.CASINO)
            }
            LobbyGames.chunked(2).forEach { games ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    games.forEach { game -> LobbyTile(game, Modifier.weight(1f)) { onNavigate(game.route) } }
                }
            }
        }
    } else {
        val options = wheelOptions ?: progress?.spinners?.get(tier.path)?.rewardOptions.orEmpty()
        val delayMs = remaining(tier)
        ArcadePage(spinnerScroll) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconActionChip(Icons.AutoMirrored.Filled.ArrowBack, "Back to Arena", { spinningDesk = false })
                Box(Modifier.weight(1f).padding(start = 6.dp)) { ArcadeTitle("Prize Wheels") }
                IconActionChip(Icons.Filled.Refresh, "Refresh wheel status", { reload++ }, enabled = !action.busy)
            }
            ArcadeChips {
                SpinnerTier.entries.forEach { item ->
                    val time = remaining(item)
                    FilterChip(tier == item, { tier = item; action.error = null }, {
                        Column {
                            Text(item.label, fontWeight = FontWeight.Black)
                            if (progress != null) Text(if (time <= 0) "Ready" else countdown(time),
                                color = if (time <= 0) NeonEmerald else MutedInk, style = MaterialTheme.typography.labelSmall)
                        }
                    }, enabled = !action.busy)
                }
            }
            if (options.isNotEmpty()) {
                ArcadeWheel(options.indices.map { ArcadeColors[it % ArcadeColors.size] },
                    { rotation.value }, options.map(::coins), litIndex = prize?.wedgeIndex, rimBulbs = true)
                ArcadeButton(if (delayMs > 0) countdown(delayMs) else "SPIN", delayMs <= 0 && !action.busy, NeonAmber) {
                    action.run {
                        prize = null
                        val response = try {
                            repository.mutate { spin(tier.path) }
                        } catch (failure: RpsApiException) {
                            if (failure.status == 429) reload++
                            throw failure
                        }
                        cooldowns[tier.path] = response.nextSpin
                        val strips = response.options.ifEmpty { options }
                        wheelOptions = strips
                        val index = response.wedgeIndex
                        if (index != null && index in strips.indices) {
                            spinArcadeWheel(rotation, wheelLanding(index, strips.size), strips.size, sound, reduced)
                        }
                        prize = response
                        if (response.reward > 0) sound?.coinCascade()
                    }
                }
            } else if (statusError == null) {
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            prize?.let { RewardBanner(it) }
            ArcadeError(statusError)
            ArcadeError(action.error)
        }
    }
}

@Composable
private fun CasinoHero(onPlay: (CasinoTable?) -> Unit) {
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonPink, animateSheen = true) {
        Box(Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Color(0xFF2B1134), Color.Transparent, Color(0x3321DAF1))))) {
            CasinoPattern(Modifier.matchParentSize())
            HeraldicBadgeArt("casino", "arena-elephant", NeonCyan,
                Modifier.align(Alignment.TopEnd).padding(end = 10.dp).size(107.dp))
            Column(Modifier.fillMaxWidth().padding(13.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Casino Floor", fontWeight = FontWeight.Black, style = MaterialTheme.typography.headlineSmall)
                ArcadePill("10 GAMES  ·  x248", NeonCyan)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    val shape = CircleShape
                    Box(Modifier.weight(1f).height(48.dp).clip(shape)
                        .background(Brush.horizontalGradient(listOf(NeonPink, NeonCyan)))
                        .clickable(role = Role.Button) { onPlay(null) }, contentAlignment = Alignment.Center) {
                        Text("PLAY", color = Obsidian, fontWeight = FontWeight.Black, style = MaterialTheme.typography.titleLarge)
                    }
                    listOf(CasinoTable.Plinko, CasinoTable.Tower, CasinoTable.Crash).forEach { game ->
                        IconActionChip(game.icon, game.label, { onPlay(game) }, tint = game.accent)
                    }
                }
            }
        }
    }
}

@Composable
private fun CasinoPattern(modifier: Modifier) {
    Canvas(modifier) {
        val gap = 18.dp.toPx()
        for (line in 0..((size.width + size.height) / gap).toInt()) {
            val x = line * gap
            drawLine(NeonCyan.copy(alpha = .10f), Offset(x, 0f), Offset(x - size.height, size.height))
        }
    }
}

@Composable
private fun LobbyTile(game: LobbyGame, modifier: Modifier, onClick: () -> Unit) {
    HolographicFoilCard(modifier.heightIn(min = 98.dp).clip(ArcadeShape).clickable(role = Role.Button, onClick = onClick),
        rarityColor = game.accent, animateSheen = false) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Icon(game.icon, null, Modifier.size(23.dp), tint = game.accent)
            Text(game.title, fontWeight = FontWeight.Black, style = MaterialTheme.typography.titleSmall)
            ArcadePill(game.tag, game.accent)
        }
    }
}

@Composable
private fun RewardBanner(prize: SpinnerResponse) {
    BamCardSlam(prize.nextSpin, Modifier.fillMaxWidth(), NeonAmber) {
        Row(Modifier.fillMaxWidth().background(PanelRaised, ArcadeShape)
            .border(1.dp, NeonAmber, ArcadeShape).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Filled.Stars, null, tint = NeonAmber)
            Text("+${coins(prize.reward)} coins", Modifier.weight(1f), color = NeonAmber, fontWeight = FontWeight.Black,
                style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"))
            prize.boostedProfit?.takeIf { it > 0 }?.let { ArcadePill("+${coins(it)} boost", NeonEmerald) }
        }
    }
}

private val SpinnerTier.label: String
    get() = when (this) {
        SpinnerTier.HOURLY -> "1H"
        SpinnerTier.TWELVE_HOUR -> "12H"
        SpinnerTier.DAILY -> "Daily"
        SpinnerTier.WEEKLY -> "Weekly"
    }

private fun countdown(ms: Long): String {
    val seconds = ((ms + 999L) / 1_000L).coerceAtLeast(0L)
    val days = seconds / 86_400L
    val clock = String.format(Locale.US, "%02d:%02d:%02d", seconds / 3_600L % 24, seconds / 60L % 60, seconds % 60)
    return if (days > 0) "${days}d $clock" else clock
}

