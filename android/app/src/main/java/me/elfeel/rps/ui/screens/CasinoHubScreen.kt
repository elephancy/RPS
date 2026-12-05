package me.elfeel.rps.ui.screens

import android.os.SystemClock
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.elfeel.rps.RpsRoute
import me.elfeel.rps.data.*
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.audio.SoundHaptics
import me.elfeel.rps.ui.components.*
import me.elfeel.rps.ui.theme.*
import java.time.Instant
import java.util.Locale
import java.util.WeakHashMap
import kotlin.math.*

internal enum class CasinoTable(val label: String, val icon: ImageVector, val accent: Color) {
    Plinko("Plinko", Icons.Filled.ScatterPlot, NeonCyan),
    Tower("Dragon Tower", Icons.Filled.Fort, NeonEmerald),
    Crash("Crash", Icons.Filled.RocketLaunch, NeonPink),
    Blackjack("Blackjack", Icons.Filled.Style, NeonAmber),
    Roulette("Roulette", Icons.Filled.MotionPhotosOn, NeonPink),
    Slots("Slots", Icons.Filled.Casino, NeonAmber),
    Coin("Coin Flip", Icons.Filled.Toll, NeonCyan),
    HigherLower("Hi-Lo", Icons.Filled.SwapVert, NeonEmerald),
    Dice("Dice", Icons.Filled.Filter5, NeonPink),
    Race("Bot Race", Icons.Filled.Flag, NeonCyan)
}

// The existing Casino route has no nav arguments. Consume the shortcut once for this repository.
private val casinoShortcuts = WeakHashMap<RpsRepository, CasinoTable>()

internal fun queueCasinoTable(repository: RpsRepository, table: CasinoTable) {
    casinoShortcuts[repository] = table
}
private val RaceNames = listOf("ByteJackal", "TurboCrane", "GlassRook", "EchoLynx", "VantaDice", "NeonLatch")
internal val ArcadeShape = RoundedCornerShape(18.dp)
internal val ArcadeColors = listOf(NeonCyan, NeonPink, NeonEmerald, NeonAmber, Color(0xFFB7A0FF))
internal fun coins(value: Number): String {
    val amount = value.toDouble()
    val format = if (abs(amount - round(amount)) < 0.000001) "%,.0f" else "%,.2f"
    return String.format(Locale.US, format, amount)
}
internal fun times(value: Double) = "x${compactMultiplier(value)}"
internal fun epoch(value: String?) = runCatching { value?.let { Instant.parse(it).toEpochMilli() } }.getOrNull()
internal fun String.arcadeTitle() = replaceFirstChar { it.titlecase(Locale.ROOT) }
internal fun Exception.arcadeMessage(): String =
    (this as? RpsApiException)?.message ?: "Connection interrupted. Please try again."

internal class ArcadeAction(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
    fun run(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                block()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                error = failure.arcadeMessage()
            } finally {
                busy = false
            }
        }
    }
}

@Composable
internal fun rememberArcadeAction(): ArcadeAction {
    val scope = rememberCoroutineScope()
    return remember(scope) { ArcadeAction(scope) }
}

@Composable
internal fun ArcadePage(scroll: ScrollState = rememberScrollState(), content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxSize().background(Obsidian).verticalScroll(scroll).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content
    )
}

@Composable
internal fun ArcadeTitle(title: String) {
    Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
}

@Composable
internal fun ArcadeError(message: String?) {
    if (message != null) Text(message, color = MaterialTheme.colorScheme.error)
}

@Composable
internal fun ArcadeButton(label: String, enabled: Boolean, accent: Color = NeonCyan, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp),
        colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = Obsidian)
    ) { Text(label, fontWeight = FontWeight.Black) }
}

@Composable
internal fun ArcadeChips(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

@Composable
internal fun ArcadeBet(bet: Int, onBet: (Int) -> Unit, balance: Double, locked: Boolean, lastBet: Int?) {
    OutlinedTextField(
        value = if (bet == 0) "" else bet.toString(),
        onValueChange = { input -> if (input.length <= 6 && input.all { it in '0'..'9' }) onBet(input.toIntOrNull() ?: 0) },
        modifier = Modifier.fillMaxWidth(), enabled = !locked, singleLine = true,
        label = { Text("Wager") }, textStyle = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum"),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
    )
    QuickBetBar(bet, onBet, balance, min = 1, lastBet = lastBet, disabled = locked)
}

@Composable
internal fun ArcadeBanner(text: String, trigger: Any, color: Color = NeonEmerald) {
    BamCardSlam(trigger = trigger, modifier = Modifier.fillMaxWidth(), impactColor = color) {
        Text(
            text, Modifier.fillMaxWidth().background(color.copy(alpha = 0.12f), ArcadeShape)
                .border(1.dp, color.copy(alpha = 0.6f), ArcadeShape).padding(14.dp),
            color = color, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold
        )
    }
}

@Composable
internal fun ArcadePill(label: String, accent: Color, modifier: Modifier = Modifier) {
    Text(label, modifier.background(accent.copy(alpha = .12f), CircleShape)
        .border(1.dp, accent.copy(alpha = .45f), CircleShape).padding(horizontal = 8.dp, vertical = 3.dp),
        color = accent, fontWeight = FontWeight.Black,
        style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"))
}

@Composable
fun CasinoHubScreen(repository: RpsRepository, onNavigate: (String) -> Unit) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val balance = stats?.balance ?: 0.0
    val shortcut = remember(repository) { casinoShortcuts.remove(repository) }
    var selected by rememberSaveable { mutableStateOf(shortcut ?: CasinoTable.Plinko) }
    var bet by rememberSaveable { mutableIntStateOf(100) }
    var lastBet by rememberSaveable { mutableStateOf<Int?>(null) }
    val action = rememberArcadeAction()
    var crashId by rememberSaveable { mutableStateOf<String?>(null) }
    var blackjack by remember { mutableStateOf<BlackjackState?>(null) }
    var blackjackReady by remember { mutableStateOf(false) }
    val tables = rememberSaveableStateHolder()
    val available = bet in 1..100_000 && bet <= balance && !action.busy
    val placed: () -> Unit = { lastBet = bet }
    val selectorScroll = rememberScrollState()
    val scroll = rememberScrollState()

    LaunchedEffect(shortcut) { if (shortcut != null && crashId == null) selected = shortcut }
    LaunchedEffect(selected) { scroll.scrollTo(0) }

    ArcadePage(scroll) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconActionChip(Icons.AutoMirrored.Filled.ArrowBack, "Back to Arena", { onNavigate(RpsRoute.GAMES) },
                enabled = crashId == null && !action.busy)
            Box(Modifier.padding(start = 6.dp)) { ArcadeTitle("Casino Floor") }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(selectorScroll), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            CasinoTable.entries.forEach { table ->
                FilterChip(selected == table, {
                    selected = table
                    action.error = null
                }, label = { Text(table.label, maxLines = 1) },
                    leadingIcon = { Icon(table.icon, null, Modifier.size(17.dp), tint = table.accent) },
                    enabled = !action.busy && crashId == null)
            }
        }
        tables.SaveableStateProvider(selected.name) {
            val wager: @Composable () -> Unit = {
                ArcadeBet(bet, { bet = it }, balance, action.busy || crashId != null ||
                    (selected == CasinoTable.Blackjack && blackjack?.active == true), lastBet)
            }
            when (selected) {
                CasinoTable.Plinko -> PlinkoDesk(repository, action, bet, available, placed, wager)
                CasinoTable.Tower -> TowerDesk(repository, action, bet, available, placed, wager)
                CasinoTable.Crash -> CrashDesk(repository, action, bet, available, crashId, { crashId = it }, placed)
                CasinoTable.Blackjack -> BlackjackDesk(repository, action, bet, available, blackjack, { blackjack = it }, blackjackReady, { blackjackReady = it }, placed)
                CasinoTable.Roulette -> RouletteDesk(repository, action, bet, available, placed)
                CasinoTable.Slots -> SlotsDesk(repository, action, bet, available, placed)
                CasinoTable.Coin -> CoinDesk(repository, action, bet, available, placed)
                CasinoTable.HigherLower -> HigherLowerDesk(repository, action, bet, available, placed)
                CasinoTable.Dice -> DiceDesk(repository, action, bet, available, placed)
                CasinoTable.Race -> RaceDesk(repository, action, bet, available, placed)
            }
            if (selected != CasinoTable.Plinko && selected != CasinoTable.Tower && crashId == null &&
                !(selected == CasinoTable.Blackjack && blackjack?.active == true)) wager()
        }
        ArcadeError(action.error)
    }
}

private enum class PlinkoRisk(val wire: String, val label: String, val color: Color) {
    Low("low", "Low", NeonEmerald),
    Medium("medium", "Med", NeonAmber),
    High("high", "High", NeonPink)
}

// The endpoint returns the landed multiplier. Mirror the server paytable for the other slot labels.
private val PlinkoPaytable = mapOf(
    8 to listOf(
        listOf(5.6, 2.2, 1.37, .85, .5),
        listOf(11.0, 2.9, 1.51, .65, .4),
        listOf(25.0, 3.96, 1.25, .5, .2)
    ),
    12 to listOf(
        listOf(9.0, 3.0, 1.7, 1.25, 1.06, .99, .62),
        listOf(18.0, 5.0, 2.7, 1.62, 1.13, .82, .45),
        listOf(45.0, 10.0, 4.0, 2.33, 1.19, .51, .2)
    ),
    16 to listOf(
        listOf(15.0, 4.0, 2.4, 1.65, 1.26, 1.19, 1.11, .93, .65),
        listOf(35.0, 12.0, 5.0, 2.55, 1.85, 1.4, 1.15, .78, .4),
        listOf(110.0, 50.0, 15.0, 6.5, 3.0, 1.6, .9, .45, .2)
    )
)
private fun compactMultiplier(value: Double) = coins(value).let { if ('.' in it) it.trimEnd('0').trimEnd('.') else it }

@Composable
private fun PlinkoDesk(
    repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean,
    placed: () -> Unit, wager: @Composable () -> Unit
) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    var risk by rememberSaveable { mutableStateOf(PlinkoRisk.Low) }
    var rows by rememberSaveable { mutableIntStateOf(12) }
    var drop by remember { mutableStateOf<PlinkoResponse?>(null) }
    var landed by remember { mutableStateOf(false) }
    val descent = remember { Animatable(0f) }
    val impact = remember { Animatable(1f) }
    val result = drop
    val landedResult = result?.takeIf { landed }
    val displayedRows = result?.rows ?: rows
    val half = PlinkoPaytable.getValue(displayedRows)[risk.ordinal]

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        ArcadePill(landedResult?.let { times(it.multiplier) } ?: "${times(half.first())} MAX", risk.color)
        landedResult?.let {
            ArcadePill("+${coins(it.payout)} coins", if (it.won) NeonEmerald else NeonPink)
        }
    }
    Box(Modifier.fillMaxWidth().clip(ArcadeShape).background(Panel).border(1.dp, Outline, ArcadeShape)
        .semantics {
            val landing = landedResult?.let { ", slot ${it.bucket + 1}, ${times(it.multiplier)}" }.orEmpty()
            contentDescription = "Plinko board, $displayedRows rows$landing"
        }) {
        Column(Modifier.fillMaxWidth().padding(8.dp)) {
            PlinkoBoard(displayedRows, result, { descent.value }, risk.color)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(1.dp)) {
                repeat(displayedRows + 1) { index ->
                    val slotResult = landedResult?.takeIf { it.bucket == index }
                    val hit = slotResult != null
                    val value = slotResult?.multiplier ?: half[min(index, displayedRows - index)]
                    val tint = if (hit) NeonEmerald else lerpPlinkoColor(index, displayedRows, risk.color)
                    Box(Modifier.weight(1f).height(25.dp).background(tint.copy(alpha = if (hit) .75f else .20f), CircleShape),
                        contentAlignment = Alignment.Center) {
                        if (hit) ImpactShockwave(impact.value, tint, Modifier.matchParentSize())
                        Text(compactMultiplier(value), color = if (hit) Obsidian else tint,
                            fontSize = if (displayedRows == 16) 8.sp else 10.sp, maxLines = 1,
                            fontWeight = FontWeight.Black,
                            style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"))
                    }
                }
            }
        }
    }
    ArcadeChips {
        PlinkoRisk.entries.forEach { item ->
            FilterChip(risk == item, { risk = item; drop = null; landed = false }, { Text(item.label) }, enabled = !action.busy)
        }
        listOf(8, 12, 16).forEach { count ->
            FilterChip(rows == count, { rows = count; drop = null; landed = false }, { Text(count.toString()) }, enabled = !action.busy)
        }
    }
    ArcadeButton("DROP  ·  ${coins(bet)}", available, risk.color) {
        action.run {
            drop = null
            landed = false
            val response = repository.mutate { playPlinko(PlinkoRequest(bet.toDouble(), risk.wire, rows)) }
            placed()
            descent.snapTo(0f)
            drop = response
            if (!reduced && response.path.size == response.rows) {
                for (row in response.path.indices) {
                    descent.animateTo(row + 1f, tween((158 - row * 5).coerceAtLeast(76), easing = LinearEasing))
                    sound?.wheelTick()
                }
                descent.animateTo(response.rows + 1f, tween(130, easing = FastOutSlowInEasing))
            } else {
                descent.snapTo(response.rows + 1f)
                sound?.wheelTick()
            }
            if (!reduced) impact.snapTo(0f)
            landed = true
            if (response.won) sound?.coinCascade()
            if (!reduced) impact.animateTo(1f, tween(410))
        }
    }
    wager()
}

private fun lerpPlinkoColor(index: Int, rows: Int, accent: Color): Color =
    androidx.compose.ui.graphics.lerp(NeonCyan, accent, abs(index - rows / 2f) / (rows / 2f))

@Composable
private fun PlinkoBoard(rows: Int, drop: PlinkoResponse?, descent: () -> Float, accent: Color) {
    val rightSteps = remember(drop) { drop?.path.orEmpty().runningFold(0, Int::plus) }
    Canvas(Modifier.fillMaxWidth().height(255.dp)) {
        val stepX = (size.width + 1.dp.toPx()) / (rows + 1)
        val firstY = 16.dp.toPx()
        val stepY = (size.height - 9.dp.toPx() - firstY) / rows
        fun peg(row: Int, right: Int) = Offset(center.x + (right - row / 2f) * stepX, firstY + row * stepY)

        val amount = descent()
        val row = floor(amount).toInt().coerceIn(0, rows)
        val fraction = (amount - row).coerceIn(0f, 1f)
        val pegRadius = min(2.7.dp.toPx(), stepX * .12f)
        repeat(rows) { level ->
            for (column in 0..level) {
                val point = peg(level, column)
                drawCircle(NeonCyan.copy(alpha = .16f), pegRadius * 2.1f, point)
                drawCircle(NeonCyan.copy(alpha = .77f), pegRadius, point)
                if (drop != null && level == row && rightSteps.getOrNull(level) == column && fraction < .65f) {
                    val ripple = fraction / .65f
                    drawCircle(accent.copy(alpha = (1f - ripple) * .75f), pegRadius * (2 + ripple * 3), point,
                        style = Stroke(1.dp.toPx()))
                }
            }
        }
        val ball = when {
            drop == null -> Offset(center.x, 5.dp.toPx())
            row == rows -> peg(rows, drop.bucket).let {
                Offset(it.x, it.y + fraction * 5.dp.toPx())
            }
            else -> {
                val from = peg(row, rightSteps.getOrElse(row) { 0 })
                val to = peg(row + 1, rightSteps.getOrElse(row + 1) { drop.bucket })
                Offset(from.x + (to.x - from.x) * fraction,
                    from.y + (to.y - from.y) * fraction - sin(fraction * PI).toFloat() * stepY * .47f)
            }
        }
        val radius = min(4.5.dp.toPx(), stepX * .24f)
        drawCircle(Brush.radialGradient(listOf(accent.copy(alpha = .7f), Color.Transparent), ball, radius * 3),
            radius * 3, ball)
        drawCircle(accent, radius, ball)
        drawCircle(Color.White, radius * .43f, ball - Offset(radius * .20f, radius * .25f))
    }
}

private enum class TowerDifficulty(val wire: String, val label: String, val cols: Int) {
    Easy("easy", "Easy", 4), Medium("medium", "Med", 3), Hard("hard", "Hard", 2)
}

private data class TowerRound(
    val id: String,
    val difficulty: TowerDifficulty,
    val totalRows: Int,
    val row: Int,
    val currentMultiplier: Double,
    val nextMultiplier: Double?,
    val potentialReward: Double,
    val nextReward: Double,
    val revealed: List<TowerRevealedRow> = emptyList(),
    val allTraps: List<List<Int>> = emptyList(),
    val exploded: Boolean = false,
    val paid: Double? = null
) {
    val active get() = !exploded && paid == null
}

private fun TowerActiveResponse.toRound(): TowerRound? {
    if (!active) return null
    val level = TowerDifficulty.entries.firstOrNull { it.wire == difficulty }
    check(level != null && sessionId != null && cols == level.cols && totalRows != null && currentRow != null &&
        currentMultiplier != null && nextMultiplier != null)
    return TowerRound(sessionId, level, totalRows, currentRow, currentMultiplier, nextMultiplier,
        potentialReward ?: (bet ?: 0.0) * currentMultiplier, nextPotentialReward ?: 0.0, revealedRows)
}

@Composable
private fun TowerDesk(
    repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean,
    placed: () -> Unit, wager: @Composable () -> Unit
) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    var difficulty by rememberSaveable { mutableStateOf(TowerDifficulty.Easy) }
    var round by remember { mutableStateOf<TowerRound?>(null) }
    var ready by remember { mutableStateOf(false) }
    var impactRow by remember { mutableStateOf<TowerRevealedRow?>(null) }
    val shock = remember { Animatable(1f) }

    suspend fun sync() {
        val resumed = repository.read { getTowerActive() }.toRound()
        round = resumed
        resumed?.let { difficulty = it.difficulty }
        ready = true
    }
    suspend fun <T> settle(call: suspend () -> T): T {
        try {
            return call()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            ready = false
            try {
                sync()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Leave the round locked until the server state can be loaded.
            }
            throw failure
        }
    }

    LaunchedEffect(repository) { action.run { sync() } }
    LaunchedEffect(impactRow, reduced) {
        if (impactRow != null && !reduced) {
            shock.snapTo(0f)
            shock.animateTo(1f, tween(440))
        }
    }
    val board = round
    val active = board?.active == true
    val cols = board?.difficulty?.cols ?: difficulty.cols
    val totalRows = board?.totalRows ?: 8
    if (board != null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ArcadePill("${board.row}/$totalRows", NeonCyan)
            ArcadePill(times(board.currentMultiplier), NeonEmerald)
            board.nextMultiplier?.let { ArcadePill("Next +${coins(board.nextReward)}", NeonAmber) }
        }
    }
    Box(Modifier.fillMaxWidth().clip(ArcadeShape).background(Panel).border(1.dp, Outline, ArcadeShape)) {
        Column(Modifier.fillMaxWidth().padding(8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            for (row in totalRows - 1 downTo 0) {
                val opened = board?.revealed?.firstOrNull { it.row == row }
                val traps = board?.allTraps?.getOrNull(row) ?: opened?.traps.orEmpty()
                val live = active && board?.row == row
                val multiplier = if (live) board?.nextMultiplier else .97 * (cols.toDouble() / (cols - 1)).pow(row + 1)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.width(58.dp), contentAlignment = Alignment.CenterStart) {
                        ArcadePill(times(multiplier ?: 1.0), if (live) NeonAmber else MutedInk)
                    }
                    repeat(cols) { col ->
                        val picked = opened?.col == col
                        val trap = col in traps
                        TowerTile(Modifier.weight(1f), row, col, live, picked, trap, board?.exploded == true,
                            enabled = live && ready && !action.busy) {
                            val current = board ?: return@TowerTile
                            action.run {
                                val response = settle { repository.mutate { stepTower(TowerStepRequest(current.id, col, row)) } }
                                val reveal = TowerRevealedRow(response.row, response.col, response.traps)
                                round = current.copy(row = response.currentRow, currentMultiplier = response.currentMultiplier,
                                    nextMultiplier = response.nextMultiplier, potentialReward = response.potentialReward,
                                    nextReward = response.nextPotentialReward, revealed = current.revealed + reveal,
                                    allTraps = response.allTraps.orEmpty(), exploded = response.exploded,
                                    paid = response.payout.takeIf { response.autoCashedOut })
                                if (response.exploded) {
                                    impactRow = reveal
                                    sound?.explosion()
                                } else {
                                    sound?.gemChime()
                                    if (response.autoCashedOut) sound?.coinCascade()
                                }
                            }
                        }
                    }
                }
            }
        }
        if (board?.exploded == true) ImpactShockwave(shock.value, NeonPink, Modifier.matchParentSize())
    }
    when {
        !ready -> Row(verticalAlignment = Alignment.CenterVertically) {
            if (action.busy) LinearProgressIndicator(Modifier.weight(1f))
            else IconActionChip(Icons.Filled.Refresh, "Reload Dragon Tower", { action.run { sync() } })
        }
        board == null -> {
            ArcadeChips {
                TowerDifficulty.entries.forEach { item ->
                    FilterChip(item == difficulty, { difficulty = item }, { Text("${item.label} · ${item.cols}") },
                        enabled = !action.busy)
                }
            }
            ArcadeButton("CLIMB  ·  ${coins(bet)}", available, NeonEmerald) {
                action.run {
                    val started = settle { repository.mutate { startTower(TowerStartRequest(bet.toDouble(), difficulty.wire)) } }
                    placed()
                    round = TowerRound(started.sessionId, difficulty, started.totalRows, started.currentRow,
                        started.currentMultiplier, started.nextMultiplier, started.potentialReward ?: started.bet,
                        started.nextPotentialReward)
                }
            }
            wager()
        }
        board.active -> ArcadeButton("CASH OUT  ·  ${coins(board.potentialReward)}", board.row > 0 && !action.busy, NeonEmerald) {
            action.run {
                val result = settle { repository.mutate { cashOutTower(SessionRequest(board.id)) } }
                round = board.copy(currentMultiplier = result.multiplier, nextMultiplier = null,
                    allTraps = result.allTraps, paid = result.reward)
                sound?.coinCascade()
            }
        }
        else -> {
            ArcadeBanner(board.paid?.let { "+${coins(it)} coins" } ?: "TRAP", board.id, if (board.exploded) NeonPink else NeonEmerald)
            ArcadeButton("NEW ROUND", !action.busy, NeonCyan) {
                round = null
                impactRow = null
                action.error = null
            }
        }
    }
}

@Composable
private fun TowerTile(
    modifier: Modifier, row: Int, col: Int, live: Boolean, picked: Boolean, trap: Boolean,
    bust: Boolean, enabled: Boolean, onClick: () -> Unit
) {
    val color = when {
        trap -> NeonPink
        picked -> NeonEmerald
        live -> NeonAmber
        else -> Outline
    }
    val state = when {
        picked && trap && bust -> "Hit trap"
        trap -> "Trap"
        picked -> "Gem"
        live -> "Choose"
        else -> "Locked"
    }
    val shape = RoundedCornerShape(7.dp)
    Box(modifier.height(35.dp).clip(shape)
        .background(Brush.verticalGradient(listOf(color.copy(alpha = if (live || picked) .31f else .12f), PanelRaised)))
        .border(1.dp, color.copy(alpha = if (live || picked) .88f else .36f), shape)
        .semantics { contentDescription = "Row ${row + 1}, column ${col + 1}, $state" }
        .then(if (live) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier),
        contentAlignment = Alignment.Center) {
        if (trap || picked || live) {
            val icon = when {
                trap -> Icons.Filled.LocalFireDepartment
                picked -> Icons.Filled.Diamond
                else -> Icons.Filled.KeyboardArrowUp
            }
            Icon(icon, null, Modifier.size(21.dp), tint = color.copy(alpha = if (trap && !picked) .41f else 1f))
        }
    }
}

private const val CrashLimit = 50.01

@Composable
private fun CrashDesk(
    repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean,
    sessionId: String?, onSession: (String?) -> Unit, placed: () -> Unit
) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    var history by remember { mutableStateOf<List<CrashHistoryEntry>>(emptyList()) }
    var historyError by remember { mutableStateOf<String?>(null) }
    var historyReload by remember { mutableIntStateOf(0) }
    var autoInput by rememberSaveable { mutableStateOf("") }
    var target by rememberSaveable { mutableStateOf<Double?>(null) }
    var rate by rememberSaveable { mutableDoubleStateOf(CRASH_CURVE_RATE) }
    var startElapsedMs by rememberSaveable { mutableLongStateOf(0L) }
    var wager by rememberSaveable { mutableDoubleStateOf(0.0) }
    val elapsed = remember { mutableDoubleStateOf(0.0) }
    val liveMultiplier by remember {
        derivedStateOf { crashCashoutMultiplierAt(elapsed.doubleValue.coerceAtMost(ln(CrashLimit) / rate), rate) }
    }
    var result by remember { mutableStateOf<CrashCashoutResponse?>(null) }
    val flash = remember { Animatable(1f) }
    fun settle(multiplier: Double) {
        val id = sessionId ?: return
        action.run {
            val response = try {
                repository.mutate { cashOutCrash(CrashCashoutRequest(id, multiplier)) }
            } catch (failure: RpsApiException) {
                if (failure.status == 404) onSession(null)
                throw failure
            }
            result = response
            onSession(null)
            historyReload++
            if (response.won) sound?.coinCascade() else sound?.explosion()
        }
    }

    LaunchedEffect(repository, historyReload) {
        try {
            history = repository.read { getCrashHistory() }.take(16)
            historyError = null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            historyError = failure.arcadeMessage()
        }
    }
    val latestSettle by rememberUpdatedState<(Double) -> Unit>({ settle(it) })
    LaunchedEffect(sessionId, reduced) {
        if (sessionId == null) return@LaunchedEffect
        var nextTick = 0.0
        var nextAttempt = 0.0
        var attempts = 0
        while (true) {
            if (reduced) {
                delay(50)
                elapsed.doubleValue = ((SystemClock.elapsedRealtime() - startElapsedMs) / 1000.0).coerceAtLeast(0.0)
            } else {
                withFrameNanos {
                    elapsed.doubleValue = ((SystemClock.elapsedRealtime() - startElapsedMs) / 1000.0).coerceAtLeast(0.0)
                }
            }
            val seconds = elapsed.doubleValue
            val multiplier = crashMultiplierAt(seconds.coerceAtMost(65.0), rate)
            if (seconds >= nextTick && multiplier < CrashLimit && !action.busy) {
                sound?.wheelTick()
                nextTick = seconds + (1.1 - seconds * 0.012).coerceAtLeast(0.28)
            }
            val threshold = target ?: CrashLimit
            if (multiplier >= threshold && seconds >= nextAttempt && attempts < 3 && !action.busy) {
                attempts++
                nextAttempt = seconds + 2.0
                latestSettle(threshold)
            }
        }
    }

    LaunchedEffect(result, reduced) {
        if (result?.won == false && !reduced) {
            flash.snapTo(0f)
            flash.animateTo(1f, tween(440))
        }
    }

    ArcadeChips {
        history.forEach { entry ->
            val accent = when {
                entry.crashPoint < 1.5 -> NeonPink
                entry.crashPoint < 3 -> NeonCyan
                entry.crashPoint < 10 -> NeonEmerald
                else -> NeonAmber
            }
            Text(times(entry.crashPoint), Modifier.background(accent.copy(alpha = 0.12f), CircleShape)
                .border(1.dp, accent.copy(alpha = 0.45f), CircleShape).padding(horizontal = 10.dp, vertical = 6.dp), color = accent)
        }
    }
    if (historyError != null) IconActionChip(Icons.Filled.Refresh, "Reload flight history", { historyReload++ })

    val shown = when {
        sessionId != null -> liveMultiplier
        result?.won == true -> result?.cashedOutAt ?: 1.0
        else -> result?.crashPoint ?: 1.0
    }
    val accent = when (result?.won) {
        true -> NeonEmerald
        false -> NeonPink
        null -> NeonCyan
    }
    val chartTime: () -> Double = if (sessionId != null) {
        { elapsed.doubleValue.coerceAtMost(ln(CrashLimit) / rate) }
    } else {
        { ln(shown.coerceAtLeast(1.0)) / rate }
    }
    Box(
        Modifier.fillMaxWidth().height(246.dp).clip(ArcadeShape).background(Panel).border(1.dp, accent.copy(alpha = 0.45f), ArcadeShape),
        contentAlignment = Alignment.Center
    ) {
        CrashCurve(chartTime, rate, accent, reduced)
        if (result?.won == false) {
            Box(Modifier.matchParentSize().graphicsLayer { alpha = (1f - flash.value) * 0.5f }.background(NeonPink))
            ImpactShockwave(flash.value, NeonPink, Modifier.matchParentSize())
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(times(shown), color = accent, style = MaterialTheme.typography.displayLarge, fontWeight = FontWeight.Black)
            Text(
                when {
                    action.busy && sessionId != null -> "SETTLING"
                    sessionId != null -> "IN FLIGHT"
                    result?.won == false -> "BUST"
                    result?.won == true -> "CASHED OUT"
                    else -> "READY"
                }, color = MutedInk, style = MaterialTheme.typography.labelLarge
            )
        }
    }
    result?.takeIf { it.won }?.let { ArcadeBanner("+${coins(it.payout)} coins", it) }
    if (sessionId != null) {
        val current = liveMultiplier.coerceAtLeast(1.01)
        val gross = floor(wager * current)
        val estimated = gross - floor(gross * 0.02)
        ArcadeButton("CASH OUT  (≈ +${coins(estimated)} coins)", !action.busy && shown >= 1.01, NeonEmerald) {
            val liveTime = (SystemClock.elapsedRealtime() - startElapsedMs) / 1000.0
            settle(crashCashoutMultiplierAt(liveTime.coerceAtMost(ln(CrashLimit) / rate), rate).coerceAtLeast(1.01))
        }
    } else {
        val entered = autoInput.toDoubleOrNull()
        val valid = autoInput.isBlank() || (entered != null && entered in 1.05..50.0)
        OutlinedTextField(
            autoInput, { if (it.length <= 8) autoInput = it.replace(',', '.') },
            Modifier.fillMaxWidth(), label = { Text("Auto-cashout · optional") },
            supportingText = { Text("1.05–50×") }, singleLine = true, isError = !valid, enabled = !action.busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)
        )
        ArcadeButton("LAUNCH", available && valid) {
            action.run {
                val started = repository.mutate { startCrash(CrashStartRequest(bet.toDouble(), entered)) }
                placed()
                rate = started.curveRate.takeIf { it.isFinite() && it > 0 } ?: CRASH_CURVE_RATE
                target = started.autoCashout
                wager = started.bet
                val initialMs = (System.currentTimeMillis() - (epoch(started.startedAt) ?: System.currentTimeMillis()))
                    .coerceIn(0L, 65_000L)
                startElapsedMs = SystemClock.elapsedRealtime() - initialMs
                elapsed.doubleValue = initialMs / 1000.0
                result = null
                onSession(started.sessionId)
            }
        }
    }
}

@Composable
private fun CrashCurve(clock: () -> Double, rate: Double, color: Color, reduced: Boolean) {
    val curve = remember { Path() }
    val fill = remember { Path() }
    Canvas(Modifier.fillMaxSize()) {
        val elapsed = clock()
        curve.reset()
        fill.reset()
        val stepX = size.width / 8
        val stepY = size.height / 6
        for (i in 1..7) drawLine(Outline.copy(alpha = 0.48f), Offset(i * stepX, 0f), Offset(i * stepX, size.height))
        for (i in 1..5) drawLine(Outline.copy(alpha = 0.48f), Offset(0f, i * stepY), Offset(size.width, i * stepY))
        val left = size.width * 0.08f
        val base = size.height * 0.88f
        val range = max(6.0, elapsed * 1.13)
        val highest = max(0.42, crashMultiplierAt(elapsed, rate) - 1) * 1.2
        curve.moveTo(left, base)
        var tip = Offset(left, base)
        for (i in 1..48) {
            val t = elapsed * i / 48
            tip = Offset(
                left + (t / range).toFloat() * size.width * 0.88f,
                base - ((crashMultiplierAt(t, rate) - 1) / highest).toFloat() * size.height * 0.76f
            )
            curve.lineTo(tip.x, tip.y)
        }
        fill.apply {
            addPath(curve)
            lineTo(tip.x, base)
            lineTo(left, base)
            close()
        }
        drawPath(fill, Brush.verticalGradient(listOf(color.copy(alpha = 0.43f), Color.Transparent), tip.y, base + 1f))
        drawPath(curve, color.copy(alpha = 0.17f), style = Stroke(12.dp.toPx()))
        drawPath(curve, color, style = Stroke(2.5.dp.toPx()))
        val glow = if (reduced) 0.5f else (0.5 + 0.5 * sin(elapsed * 8)).toFloat()
        drawCircle(color.copy(alpha = 0.16f), (11.dp + 5.dp * glow).toPx(), tip)
        drawCircle(color, 5.dp.toPx(), tip)
        drawCircle(Color.White, 2.dp.toPx(), tip)
    }
}

@Composable
private fun BlackjackDesk(
    repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean,
    hand: BlackjackState?, onHand: (BlackjackState) -> Unit, ready: Boolean, onReady: (Boolean) -> Unit,
    placed: () -> Unit
) {
    val sound = LocalSoundHaptics.current
    var deal by remember { mutableIntStateOf(0) }
    fun reload() = action.run {
        onHand(repository.read { getBlackjack() }.blackjack)
        onReady(true)
    }
    fun play(request: suspend RpsApi.() -> BlackjackResponse, fresh: Boolean = false) = action.run {
        val response = repository.mutate(call = request)
        if (fresh) {
            placed()
            deal++
        }
        onHand(response.blackjack)
        if (response.blackjack.finished && response.blackjack.result == "player") {
            sound?.coinCascade()
        }
    }

    LaunchedEffect(Unit) { if (!ready) reload() }
    Column(
        Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xFF15362F), Panel)), ArcadeShape)
            .border(1.dp, NeonEmerald.copy(alpha = .42f), ArcadeShape).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        val dealer = hand?.dealerHand.orEmpty() + if (hand?.active == true) listOf("◆") else emptyList()
        TableHand("Dealer", dealer, hand?.dealerTotal, deal, NeonPink)
        TableHand("Your hand", hand?.playerHand.orEmpty(), hand?.playerTotal, deal, NeonCyan)
    }
    if (hand?.finished == true) {
        val title = when (hand.result) {
            "player" -> if (hand.playerTotal == 21 && hand.playerHand.size == 2) "Blackjack" else "You win"
            "blackjack" -> "Blackjack"
            "dealer" -> "Dealer wins"
            "push" -> "Push · wager returned"
            else -> "Hand settled"
        }
        ArcadeBanner(title, hand, if (hand.result == "dealer") NeonPink else NeonEmerald)
    }
    if (hand?.active == true) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { play({ hitBlackjack() }) }, enabled = hand.canHit && !action.busy, modifier = Modifier.weight(1f)) { Text("HIT") }
            Button(onClick = { play({ standBlackjack() }) }, enabled = hand.canStand && !action.busy, modifier = Modifier.weight(1f)) { Text("STAND") }
        }
    } else if (ready) {
        ArcadeButton("DEAL", available) { play({ startBlackjack(BetAmountRequest(bet.toDouble())) }, fresh = true) }
    } else {
        ArcadeButton("LOAD TABLE", !action.busy) { reload() }
    }
}

@Composable
private fun TableHand(label: String, cards: List<String>, total: Int?, deal: Int, accent: Color) {
    Text(if (total == null || cards.isEmpty()) label else "$label · $total", color = MutedInk)
    ArcadeChips {
        if (cards.isEmpty()) PlayingCard("?", accent, null)
        cards.forEachIndexed { index, card ->
            key(deal, index) {
                PlayingCard(card, accent, card)
            }
        }
    }
}

@Composable
private fun PlayingCard(label: String, accent: Color, trigger: Any?) {
    BamCardSlam(trigger = trigger, impactColor = accent) {
        HolographicFoilCard(Modifier.size(76.dp, 100.dp), rarityColor = accent, animateSheen = false) {
            Text(label, Modifier.align(Alignment.Center), fontWeight = FontWeight.Black,
                style = MaterialTheme.typography.titleLarge, color = accent)
        }
    }
}

private data class WagerReveal(val title: String, val won: Boolean, val payout: Double)

@Composable
private fun WagerBanner(result: WagerReveal?, turn: Int) {
    result?.let {
        if (it.won) ArcadeBanner("${it.title} · +${coins(it.payout)} coins", turn)
        else Text(it.title, color = NeonPink, fontWeight = FontWeight.Bold)
    }
}

internal fun wheelLanding(index: Int, count: Int): Float =
    ((-90f - (index + 0.5f) * 360f / count) % 360f + 360f) % 360f

internal suspend fun spinArcadeWheel(
    rotation: Animatable<Float, *>, target: Float, sectors: Int, sound: SoundHaptics?, reduced: Boolean
) {
    if (reduced) {
        rotation.snapTo(target)
        sound?.wheelTick()
        return
    }
    val start = rotation.value % 360f
    rotation.snapTo(start)
    var lastSector = floor((start + 90f) * sectors / 360f).toInt()
    var lastTick = 0L
    val easeOut = Easing { fraction -> 1f - (1f - fraction).pow(3) }
    rotation.animateTo(start + 1080f + (target - start + 360f) % 360f, tween(2350, easing = easeOut)) {
        val sector = floor((value + 90f) * sectors / 360f).toInt()
        val now = SystemClock.elapsedRealtime()
        if (sector != lastSector) {
            lastSector = sector
            if (now - lastTick >= 55L) {
                sound?.wheelTick()
                lastTick = now
            }
        }
    }
}

@Composable
internal fun ArcadeWheel(
    colors: List<Color>, rotation: () -> Float, labels: List<String> = emptyList(),
    litIndex: Int? = null, rimBulbs: Boolean = false
) {
    if (colors.isEmpty()) return
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(230.dp)) {
            val radius = size.minDimension * 0.44f
            val top = center - Offset(radius, radius)
            val diameter = Size(radius * 2, radius * 2)
            val angle = 360f / colors.size
            val spin = rotation()
            drawCircle(NeonAmber.copy(alpha = 0.16f), radius + 9.dp.toPx())
            if (rimBulbs) {
                repeat(32) { bulb ->
                    val radians = (spin + bulb * 11.25f) * PI / 180
                    val position = center + Offset(cos(radians).toFloat(), sin(radians).toFloat()) * (radius + 5.dp.toPx())
                    val glow = if (bulb % 2 == 0) NeonAmber else NeonCyan
                    drawCircle(glow.copy(alpha = .23f), 3.5.dp.toPx(), position)
                    drawCircle(glow, 1.6.dp.toPx(), position)
                }
            }
            colors.forEachIndexed { index, color ->
                val start = spin + index * angle
                drawArc(color.copy(alpha = if (litIndex != null && litIndex != index) .62f else .95f), start, angle, true, top, diameter)
                if (rimBulbs) {
                    drawArc(Obsidian.copy(alpha = .49f), start, angle, true, top, diameter, style = Stroke(1.dp.toPx()))
                }
                if (index == litIndex) {
                    drawArc(Color.White, start, angle, true, top, diameter, style = Stroke(2.dp.toPx()))
                }
                val radians = (start + angle / 2) * PI / 180.0
                val end = center + Offset(cos(radians).toFloat(), sin(radians).toFloat()) * (radius * 0.76f)
                if (labels.isEmpty()) drawCircle(NeonAmber.copy(alpha = 0.6f), 1.6.dp.toPx(), end)
            }
            drawCircle(NeonAmber, radius, style = Stroke(1.5.dp.toPx()))
            drawCircle(Panel, radius * 0.24f)
            drawCircle(NeonAmber, radius * 0.24f, style = Stroke(1.dp.toPx()))
            val rim = center.y - radius
            val pointer = Path().apply {
                moveTo(center.x - 8.dp.toPx(), rim - 7.dp.toPx())
                lineTo(center.x + 8.dp.toPx(), rim - 7.dp.toPx())
                lineTo(center.x, rim + 11.dp.toPx())
                close()
            }
            drawPath(pointer, NeonAmber)
        }
        if (labels.size == colors.size) {
            labels.forEachIndexed { index, label ->
                Box(Modifier.size(230.dp).graphicsLayer {
                    val angle = (rotation() + (index + 0.5f) * 360f / labels.size) * PI / 180.0
                    translationX = cos(angle).toFloat() * 76.dp.toPx()
                    translationY = sin(angle).toFloat() * 76.dp.toPx()
                }, contentAlignment = Alignment.Center) {
                    Text(label, color = Obsidian, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

@Composable
private fun RouletteDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val rotation = remember { Animatable(0f) }
    var color by rememberSaveable { mutableStateOf("red") }
    var reveal by remember { mutableStateOf<WagerReveal?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    val pockets = remember { listOf("green") + List(36) { if (it % 2 == 0) "red" else "black" } }
    val colors = remember { pockets.map { when (it) {
        "green" -> Color(0xFF167D59)
        "red" -> Color(0xFFC6385E)
        else -> PanelRaised
    } } }
    ArcadeWheel(colors, { rotation.value })
    ArcadeChips {
        listOf("red", "black", "green").forEach { value ->
            FilterChip(color == value, { color = value }, { Text(value.arcadeTitle()) }, enabled = !action.busy)
        }
    }
    WagerBanner(reveal, turn)
    ArcadeButton("SPIN", available) {
        action.run {
            reveal = null
            val result = repository.mutate { playRoulette(RouletteRequest(bet.toDouble(), color)) }
            placed()
            val landing = pockets.indices.filter { pockets[it] == result.result }.randomOrNull() ?: 0
            spinArcadeWheel(rotation, wheelLanding(landing, pockets.size), pockets.size, sound, reduced)
            reveal = WagerReveal(result.result.arcadeTitle(), result.win, result.payout)
            turn++
            if (result.win) sound?.coinCascade()
        }
    }
}

@Composable
private fun SlotsDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val reels = remember { List(3) { Animatable(0f) } }
    var symbols by remember { mutableStateOf(listOf("💎", "👑", "⭐")) }
    var reveal by remember { mutableStateOf<WagerReveal?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        symbols.forEachIndexed { index, symbol ->
            Box(Modifier.weight(1f).height(110.dp).clip(ArcadeShape).background(PanelRaised)
                .border(1.dp, ArcadeColors[index].copy(alpha = 0.65f), ArcadeShape), contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(61.dp).semantics {
                    contentDescription = "Reel ${index + 1}, ${slotName(symbol)}"
                }.graphicsLayer { translationY = reels[index].value.dp.toPx() }) {
                    drawSlotSymbol(symbol)
                }
            }
        }
    }
    WagerBanner(reveal, turn)
    ArcadeButton("SPIN REELS", available) {
        action.run {
            reveal = null
            val response = repository.mutate { playSlots(BetAmountRequest(bet.toDouble())) }
            placed()
            coroutineScope {
                reels.forEachIndexed { index, reel ->
                    launch {
                        if (!reduced) {
                            delay(index * 125L)
                            reel.animateTo(92f, tween(130))
                            reel.snapTo(-78f)
                        }
                        symbols = symbols.toMutableList().apply { this[index] = response.reel.getOrElse(index) { "💎" } }
                        sound?.cardSlam()
                        if (!reduced) reel.animateTo(0f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium))
                    }
                }
            }
            reveal = WagerReveal(response.combo ?: if (response.win) "Winning reels" else "No payout", response.win, response.payout)
            turn++
            if (response.win) sound?.coinCascade()
        }
    }
}

internal fun DrawScope.arcadePolygon(color: Color, vararg points: Pair<Float, Float>) {
    if (points.isEmpty()) return
    val path = Path().apply {
        moveTo(points[0].first * size.width, points[0].second * size.height)
        points.drop(1).forEach { (x, y) -> lineTo(x * size.width, y * size.height) }
        close()
    }
    drawPath(path, color)
}

private fun slotName(symbol: String) = when (symbol.replace("\uFE0F", "")) {
    "💎" -> "Diamond"
    "👑" -> "Crown"
    "7⃣", "7" -> "Seven"
    "⭐" -> "Star"
    "🔔" -> "Bell"
    "🍒" -> "Cherry"
    "🍋" -> "Lemon"
    "🍊" -> "Orange"
    "🍉" -> "Watermelon"
    "🍇" -> "Grapes"
    "🥝" -> "Kiwi"
    "🎰" -> "Slot machine"
    "💰" -> "Money bag"
    "🍓" -> "Strawberry"
    "🃏" -> "Joker"
    "🍀" -> "Clover"
    "🪙" -> "Coin"
    "🛎" -> "Desk bell"
    "🌈" -> "Rainbow"
    "🔥" -> "Flame"
    "💣" -> "Bomb"
    else -> "Unknown symbol"
}

private fun DrawScope.drawSlotSymbol(symbol: String) {
    val w = size.width
    val h = size.height
    val unit = size.minDimension
    fun dot(x: Float, y: Float, r: Float, color: Color) = drawCircle(color, unit * r, Offset(w * x, h * y))
    when (symbol.replace("\uFE0F", "")) {
        "💎" -> {
            arcadePolygon(NeonCyan, .12f to .33f, .29f to .12f, .72f to .12f, .88f to .33f, .5f to .93f)
            arcadePolygon(Color(0xFF127DA3), .12f to .33f, .88f to .33f, .5f to .93f, .35f to .34f)
            arcadePolygon(Color.White.copy(alpha = .8f), .29f to .12f, .56f to .12f, .35f to .34f, .12f to .33f)
        }
        "🎰" -> {
            drawRoundRect(NeonAmber, Offset(w * .13f, h * .14f), Size(w * .65f, h * .74f), CornerRadius(unit * .11f))
            drawRoundRect(Obsidian, Offset(w * .23f, h * .34f), Size(w * .45f, h * .26f), CornerRadius(unit * .035f))
            for (i in 0..2) dot(.31f + i * .14f, .47f, .045f, NeonPink)
            drawLine(NeonAmber, Offset(w * .78f, h * .59f), Offset(w * .91f, h * .34f), unit * .075f)
            dot(.91f, .32f, .065f, NeonPink)
        }
        "👑" -> {
            arcadePolygon(NeonAmber, .11f to .24f, .34f to .46f, .5f to .14f, .66f to .46f, .89f to .24f, .78f to .79f, .22f to .79f)
            dot(.5f, .62f, .07f, NeonPink)
        }
        "7⃣", "7" -> arcadePolygon(NeonPink, .17f to .17f, .82f to .17f, .82f to .34f, .48f to .86f, .26f to .86f, .61f to .36f, .17f to .36f)
        "⭐" -> {
            val points = Array(10) { i ->
                val angle = i * PI / 5 - PI / 2
                val radius = if (i % 2 == 0) .45 else .20
                (.5 + cos(angle) * radius).toFloat() to (.5 + sin(angle) * radius).toFloat()
            }
            arcadePolygon(NeonAmber, *points)
        }
        "🔔", "🛎" -> {
            dot(.5f, .79f, .11f, NeonAmber)
            drawOval(NeonAmber, Offset(w * .24f, h * .16f), Size(w * .52f, h * .61f))
            arcadePolygon(NeonAmber, .27f to .38f, .73f to .38f, .85f to .7f, .15f to .7f)
            drawLine(Color(0xFF9C5C20), Offset(w * .22f, h * .68f), Offset(w * .78f, h * .68f), unit * .06f)
        }
        "🍒" -> {
            drawLine(NeonEmerald, Offset(w * .56f, h * .14f), Offset(w * .29f, h * .65f), unit * .045f)
            drawLine(NeonEmerald, Offset(w * .56f, h * .14f), Offset(w * .72f, h * .58f), unit * .045f)
            dot(.29f, .69f, .20f, NeonPink)
            dot(.72f, .63f, .19f, Color(0xFFE34077))
            dot(.23f, .63f, .046f, Color.White)
        }
        "🍇", "🍀" -> {
            val accent = if (symbol == "🍇") ArcadeColors.last() else NeonEmerald
            listOf(.34f to .37f, .63f to .37f, .39f to .60f, .62f to .60f, .5f to .76f).forEach { (x, y) -> dot(x, y, .15f, accent) }
            drawLine(NeonEmerald, Offset(w * .5f, h * .32f), Offset(w * .64f, h * .13f), unit * .06f)
        }
        "🍉" -> {
            drawArc(NeonEmerald, 0f, 180f, true, Offset(w * .08f, h * .13f), Size(w * .84f, h * .80f))
            drawArc(NeonPink, 0f, 180f, true, Offset(w * .16f, h * .20f), Size(w * .68f, h * .63f))
            for (i in 0..2) dot(.30f + i * .2f, .61f, .027f, Obsidian)
        }
        "🍋", "🍊", "🥝", "🍓" -> {
            val accent = when (symbol) {
                "🥝" -> NeonEmerald
                "🍓" -> NeonPink
                "🍊" -> Color(0xFFFF914F)
                else -> NeonAmber
            }
            drawOval(accent, Offset(w * .16f, h * .26f), Size(w * .68f, h * .58f))
            arcadePolygon(NeonEmerald, .48f to .30f, .54f to .14f, .74f to .17f, .65f to .27f)
            dot(.34f, .44f, .064f, Color.White.copy(alpha = .75f))
        }
        "💰" -> {
            arcadePolygon(NeonAmber, .29f to .10f, .71f to .10f, .62f to .36f, .37f to .36f)
            drawOval(NeonAmber, Offset(w * .14f, h * .34f), Size(w * .72f, h * .57f))
            drawLine(Obsidian, Offset(w * .35f, h * .33f), Offset(w * .65f, h * .33f), unit * .07f)
            arcadePolygon(Obsidian, .50f to .45f, .64f to .62f, .50f to .79f, .36f to .62f)
        }
        "🪙" -> {
            dot(.5f, .54f, .36f, NeonAmber)
            drawCircle(Obsidian, unit * .25f, Offset(w * .5f, h * .54f), style = Stroke(unit * .045f))
            arcadePolygon(Color(0xFF94601C), .5f to .36f, .63f to .54f, .5f to .72f, .37f to .54f)
        }
        "🌈" -> ArcadeColors.take(4).forEachIndexed { i, color ->
            val pad = unit * (.08f + .09f * i)
            drawArc(color, 180f, 180f, false, Offset(pad, pad + unit * .14f), Size(w - 2 * pad, h - 2 * pad), style = Stroke(unit * .065f))
        }
        "🔥" -> {
            arcadePolygon(NeonPink, .5f to .07f, .68f to .43f, .77f to .31f, .87f to .62f, .69f to .88f, .30f to .88f, .13f to .65f, .28f to .40f, .35f to .50f)
            arcadePolygon(NeonAmber, .5f to .45f, .65f to .75f, .50f to .88f, .35f to .74f)
        }
        "💣" -> drawArcadeMine(NeonPink)
        "🃏" -> {
            drawRoundRect(ArcadeColors.last(), Offset(w * .22f, h * .10f), Size(w * .56f, h * .80f), CornerRadius(unit * .10f))
            arcadePolygon(Obsidian, .32f to .37f, .44f to .44f, .50f to .29f, .56f to .44f, .68f to .37f, .63f to .61f, .37f to .61f)
            dot(.5f, .72f, .065f, NeonPink)
        }
        else -> {
            arcadePolygon(ArcadeColors.last(), .50f to .10f, .88f to .50f, .50f to .90f, .12f to .50f)
            arcadePolygon(Obsidian, .50f to .27f, .71f to .50f, .50f to .73f, .29f to .50f)
        }
    }
}

internal fun DrawScope.drawArcadeMine(color: Color) {
    val u = size.minDimension
    for (i in 0..7) {
        val angle = i * PI / 4
        val direction = Offset(cos(angle).toFloat(), sin(angle).toFloat())
        drawLine(color, center + direction * u * .25f, center + direction * u * .43f, u * .075f)
    }
    drawCircle(color, u * .31f)
    drawCircle(Color.White.copy(alpha = .8f), u * .067f, center - Offset(u * .09f, u * .09f))
}

@Composable
private fun CoinDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val rotation = remember { Animatable(0f) }
    var choice by rememberSaveable { mutableStateOf("heads") }
    var face by remember { mutableStateOf("heads") }
    var turn by remember { mutableIntStateOf(0) }
    var reveal by remember { mutableStateOf<WagerReveal?>(null) }
    Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) {
        BamCardSlam(trigger = turn.takeIf { it > 0 && reveal != null }, impactColor = NeonAmber) {
            Box(
                Modifier.size(122.dp).graphicsLayer {
                    rotationY = rotation.value
                    cameraDistance = 11 * density
                }.background(Brush.radialGradient(listOf(Color(0xFF534020), Panel)), CircleShape)
                    .border(3.dp, NeonAmber, CircleShape), contentAlignment = Alignment.Center
            ) {
                val back = (rotation.value % 360f) in 90f..270f
                Text((if (back) { if (face == "heads") "tails" else "heads" } else face).arcadeTitle(),
                    Modifier.graphicsLayer { if (back) rotationY = 180f }, color = NeonAmber, fontWeight = FontWeight.Black)
            }
        }
    }
    ArcadeChips {
        listOf("heads", "tails").forEach { FilterChip(choice == it, { choice = it }, { Text(it.arcadeTitle()) }, enabled = !action.busy) }
    }
    WagerBanner(reveal, turn)
    ArcadeButton("FLIP", available) {
        action.run {
            reveal = null
            val result = repository.mutate { playCoinFlip(GuessRequest(bet.toDouble(), choice)) }
            placed()
            val landing = if (result.result == face) 1440f else 1620f
            if (!reduced) rotation.animateTo(landing, tween(920, easing = CubicBezierEasing(.2f, .7f, .25f, 1f)))
            face = result.result
            rotation.snapTo(0f)
            reveal = WagerReveal(result.result.arcadeTitle(), result.win, result.payout)
            turn++
            if (result.win) sound?.coinCascade()
        }
    }
}

@Composable
private fun HigherLowerDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    var result by remember { mutableStateOf<HigherLowerResponse?>(null) }
    var firstCard by remember { mutableStateOf<Int?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    fun play(guess: String) = action.run {
        result = null
        firstCard = null
        val response = repository.mutate { playHigherLower(GuessRequest(bet.toDouble(), guess)) }
        placed()
        firstCard = response.current
        turn++
        if (!reduced) delay(320)
        result = response
        if (response.won) sound?.coinCascade()
    }
    Text("Call the direction before the dealer draws.", color = MutedInk)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
        PlayingCard(cardRank(firstCard), NeonCyan, firstCard?.let { turn })
        PlayingCard(cardRank(result?.next), NeonAmber, result?.let { turn })
    }
    result?.let { WagerBanner(WagerReveal(if (it.won) "Correct call" else "Missed call", it.won, it.payout), turn) }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { play("higher") }, enabled = available, modifier = Modifier.weight(1f)) { Text("HIGHER") }
        Button(onClick = { play("lower") }, enabled = available, modifier = Modifier.weight(1f)) { Text("LOWER") }
    }
}

private fun cardRank(rank: Int?) = when (rank) {
    1 -> "A"
    11 -> "J"
    12 -> "Q"
    13 -> "K"
    null -> "?"
    else -> rank.toString()
}

@Composable
private fun DiceDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val shake = remember { Animatable(1f) }
    var target by rememberSaveable { mutableIntStateOf(7) }
    var dice by remember { mutableStateOf(listOf(3, 4)) }
    var reveal by remember { mutableStateOf<WagerReveal?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    Row(Modifier.fillMaxWidth().height(126.dp), horizontalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
        dice.forEachIndexed { index, face ->
            Canvas(Modifier.size(76.dp).graphicsLayer {
                translationX = sin(shake.value * 24f + index) * (1f - shake.value) * 15.dp.toPx()
                rotationZ = sin(shake.value * 31f + index) * (1f - shake.value) * 22f
            }) {
                drawRoundRect(if (index == 0) NeonCyan else NeonAmber, cornerRadius = CornerRadius(14.dp.toPx()))
                val pips = when (face) {
                    1 -> listOf(4)
                    2 -> listOf(0, 8)
                    3 -> listOf(0, 4, 8)
                    4 -> listOf(0, 2, 6, 8)
                    5 -> listOf(0, 2, 4, 6, 8)
                    else -> listOf(0, 2, 3, 5, 6, 8)
                }
                pips.forEach { pip -> drawCircle(Obsidian, size.minDimension * .073f,
                    Offset(size.width * (.25f + pip % 3 * .25f), size.height * (.25f + pip / 3 * .25f))) }
            }
        }
    }
    ArcadeChips {
        (2..12).forEach { number ->
            FilterChip(target == number, { target = number }, { Text(number.toString()) }, enabled = !action.busy)
        }
    }
    Text("Target $target · ${times(36.0 / (6 - abs(7 - target)) * 0.86)} before tax", color = NeonAmber)
    WagerBanner(reveal, turn)
    ArcadeButton("ROLL", available) {
        action.run {
            reveal = null
            val response = repository.mutate { playDiceDuel(DiceDuelRequest(bet.toDouble(), target)) }
            placed()
            dice = response.dice.take(2)
            sound?.cardSlam()
            if (!reduced) {
                shake.snapTo(0f)
                shake.animateTo(1f, tween(430))
            }
            reveal = WagerReveal("Rolled ${response.sum}", response.won, response.payout)
            turn++
            if (response.won) sound?.coinCascade()
        }
    }
}

@Composable
private fun RaceDesk(repository: RpsRepository, action: ArcadeAction, bet: Int, available: Boolean, placed: () -> Unit) {
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val lanes = remember { List(RaceNames.size) { Animatable(0f) } }
    var pick by rememberSaveable { mutableStateOf(RaceNames.first()) }
    var reveal by remember { mutableStateOf<WagerReveal?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    RaceNames.forEachIndexed { index, name ->
        val color = ArcadeColors[index % ArcadeColors.size]
        Column(Modifier.fillMaxWidth()) {
            FilterChip(pick == name, { pick = name }, { Text(name) }, enabled = !action.busy)
            Box(Modifier.fillMaxWidth().height(10.dp).clip(CircleShape).background(PanelRaised)) {
                Box(Modifier.fillMaxSize().graphicsLayer {
                    scaleX = lanes[index].value
                    transformOrigin = TransformOrigin(0f, 0.5f)
                }.background(color, CircleShape))
            }
        }
    }
    WagerBanner(reveal, turn)
    ArcadeButton("START RACE", available) {
        action.run {
            reveal = null
            val response = repository.mutate { playBotRace(BotRaceRequest(bet.toDouble(), pick)) }
            placed()
            val best = response.results.maxOfOrNull { it.score }?.coerceAtLeast(1.0) ?: 1.0
            coroutineScope {
                RaceNames.forEachIndexed { index, name ->
                    launch {
                        val score = response.results.firstOrNull { it.name == name }?.score ?: 0.0
                        val finish = (score / best).toFloat().coerceIn(0f, 1f)
                        lanes[index].snapTo(0f)
                        if (reduced) lanes[index].snapTo(finish)
                        else lanes[index].animateTo(finish, tween(1600))
                    }
                }
            }
            reveal = WagerReveal("${response.winner} wins", response.won, response.payout)
            turn++
            if (response.won) sound?.coinCascade()
        }
    }
}
