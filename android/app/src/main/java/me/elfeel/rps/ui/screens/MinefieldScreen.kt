package me.elfeel.rps.ui.screens

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import me.elfeel.rps.data.MinefieldActiveResponse
import me.elfeel.rps.data.MinefieldRevealRequest
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.MinefieldStartRequest
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.SessionRequest
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.ImpactShockwave
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.roundToInt
import kotlin.math.sin

private data class MineRound(
    val id: String,
    val rows: Int,
    val cols: Int,
    val minesCount: Int,
    val nextMultiplier: Double?,
    val nextReward: Double,
    val multiplier: Double = 1.0,
    val reward: Double = 0.0,
    val safe: Set<Int> = emptySet(),
    val shielded: Set<Int> = emptySet(),
    val mines: Set<Int> = emptySet(),
    val blast: Int = -1,
    val cashout: Double? = null,
    val shields: Int = 0,
    val cleared: Boolean = false
) {
    val active: Boolean get() = blast < 0 && cashout == null
}

private fun MinefieldActiveResponse.toRound(): MineRound? {
    if (!active) return null
    check(sessionId != null && rows != null && cols != null && minesCount != null)
    val shielded = shieldedMines.toSet()
    return MineRound(sessionId, rows, cols, minesCount, nextMultiplier, nextPotentialReward ?: 0.0,
        currentMultiplier ?: 1.0, potentialReward ?: 0.0, revealedCells.toSet() - shielded,
        shielded = shielded, shields = extraSafeClicks, cleared = cleared)
}

@Composable
fun MinefieldScreen(repository: RpsRepository) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val balance = stats?.balance ?: 0.0
    val sound = LocalSoundHaptics.current
    val reduced = LocalReducedMotion.current
    val gemStep = rememberGemStep()
    val action = rememberArcadeAction()
    var dimension by rememberSaveable { mutableIntStateOf(5) }
    var mines by rememberSaveable { mutableIntStateOf(5) }
    var bet by rememberSaveable { mutableIntStateOf(100) }
    var lastBet by rememberSaveable { mutableStateOf<Int?>(null) }
    var round by remember(repository) { mutableStateOf<MineRound?>(null) }
    var synced by remember(repository) { mutableStateOf(false) }
    var resetAvailable by remember(repository) { mutableStateOf(false) }
    var newest by remember { mutableIntStateOf(-1) }
    val wave = remember { Animatable(1f) }
    val scroll = rememberScrollState()

    suspend fun syncRound() {
        synced = false
        newest = -1
        val resumed = repository.read { getMinefieldActive() }.toRound()
        round = resumed ?: round?.takeUnless { it.active }
        synced = true
    }

    fun reconcile() = action.run {
        syncRound()
        resetAvailable = false
    }

    // A retry must use the server board if a reveal or cashout may already have landed.
    suspend fun <T> settle(call: suspend () -> T): T {
        try {
            return call().also { resetAvailable = false }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            synced = false
            resetAvailable = true
            if (failure is RpsApiException && failure.status in listOf(400, 404, 409)) {
                try {
                    syncRound()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    // Keep Reset available if the rejected round cannot be reloaded.
                }
            }
            throw failure
        }
    }

    LaunchedEffect(repository) { reconcile() }

    val board = round
    val active = board?.active == true
    val rows = board?.rows ?: dimension
    val cols = board?.cols ?: dimension

    LaunchedEffect(board?.id, board?.blast, reduced) {
        if (board != null && board.blast >= 0 && !reduced) {
            wave.snapTo(0f)
            wave.animateTo(1f, tween(460))
        } else wave.snapTo(1f)
    }

    fun selectCell(index: Int) {
        if (board == null || !board.active || !synced || board.cleared || index in board.safe || index in board.shielded) return
        action.run {
            val result = settle { repository.mutate { revealMinefield(MinefieldRevealRequest(board.id, index)) } }
            newest = index
            round = if (result.exploded) {
                sound?.explosion()
                board.copy(blast = index, mines = result.mines.orEmpty().toSet(), nextMultiplier = null)
            } else {
                val shielded = board.shielded + result.shieldedMines
                val safe = (board.safe + index) - shielded
                if (index in shielded) sound?.wheelTick() else gemStep(result.safeCount ?: safe.size)
                board.copy(
                    safe = safe, shielded = shielded, multiplier = result.currentMultiplier,
                    reward = result.potentialReward ?: board.reward, nextMultiplier = result.nextMultiplier,
                    nextReward = result.nextPotentialReward, shields = result.extraSafeClicks ?: board.shields,
                    cleared = result.cleared
                )
            }
        }
    }

    LaunchedEffect(board?.id) { scroll.scrollTo(0) }

    ArcadePage(scroll) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { ArcadeTitle("Minefield") }
            IconActionChip(Icons.Filled.Refresh, "Sync Minefield round", { reconcile() }, enabled = !action.busy)
        }
        if (board == null) {
            ArcadeChips {
                listOf(3, 5, 7).forEach { size ->
                    FilterChip(dimension == size, {
                        dimension = size
                        mines = mines.coerceAtMost(size * size - 1)
                    }, { Text("${size}×$size") }, enabled = synced && !action.busy)
                }
                ArcadePill("$mines mines", NeonPink, Modifier.align(Alignment.CenterVertically))
            }
        } else {
            ArcadeChips {
                ArcadePill("${rows}×$cols · ${board.minesCount} mines", NeonPink)
                ArcadePill(times(board.multiplier), NeonEmerald)
                board.nextMultiplier?.let { ArcadePill("Next ${times(it)} · ${coins(board.nextReward)}", NeonCyan) }
                if (board.shields > 0 && active) ArcadePill("${board.shields} shields", NeonCyan)
            }
        }
        if (!synced && action.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        Box(Modifier.fillMaxWidth().clip(ArcadeShape).background(Panel).border(1.dp, Outline, ArcadeShape)) {
            Column(Modifier.fillMaxWidth().padding(8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                repeat(rows) { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        repeat(cols) { col ->
                            val index = row * cols + col
                            key(board?.id, index) {
                                val safe = board?.safe?.contains(index) == true
                                val mine = board?.mines?.contains(index) == true
                                val shielded = board?.shielded?.contains(index) == true
                                val blast = board?.blast == index
                                MineTile(
                                    Modifier.weight(1f).aspectRatio(1f), row, col, safe, mine, shielded, blast,
                                    dimmed = mine && !active && !blast && !shielded,
                                    animate = (safe || shielded) && newest == index,
                                    enabled = active && synced && board?.cleared == false && !safe && !shielded && !action.busy
                                ) { selectCell(index) }
                            }
                        }
                    }
                }
            }
            if (board != null && board.blast >= 0) {
                Box(Modifier.matchParentSize().graphicsLayer { alpha = (1f - wave.value) * .32f }.background(NeonPink))
                ImpactShockwave(wave.value, NeonPink, Modifier.matchParentSize())
            }
        }
        when {
            !synced -> Unit
            board == null -> {
                Slider(
                    value = mines.toFloat(), onValueChange = { mines = it.roundToInt() },
                    valueRange = 2f..(dimension * dimension - 1).toFloat(),
                    steps = dimension * dimension - 4, enabled = !action.busy,
                    modifier = Modifier.semantics { contentDescription = "Mine count" }
                )
                ArcadeButton("START ROUND  ·  ${coins(bet)}", !action.busy && bet in 1..100_000 && bet <= balance) {
                    action.run {
                        val response = settle {
                            repository.mutate { startMinefield(MinefieldStartRequest(bet.toDouble(), dimension, dimension, mines)) }
                        }
                        newest = -1
                        lastBet = bet
                        round = MineRound(response.sessionId, response.rows, response.cols, response.minesCount,
                            response.nextMultiplier, response.nextPotentialReward, response.currentMultiplier,
                            shields = response.extraSafeClicks)
                    }
                }
                ArcadeBet(bet, { bet = it }, balance, action.busy, lastBet)
            }
            board.active -> {
                ArcadeButton("CASH OUT  ·  ${coins(board.reward)}", board.safe.isNotEmpty() && !action.busy, NeonEmerald) {
                    action.run {
                        val outcome = settle { repository.mutate { cashOutMinefield(SessionRequest(board.id)) } }
                        round = board.copy(cashout = outcome.reward, mines = outcome.mines.toSet(), nextMultiplier = null)
                        sound?.coinCascade()
                    }
                }
            }
            else -> {
                if (board.blast >= 0) ArcadeBanner("MINE HIT", board.id, NeonPink)
                board.cashout?.let { ArcadeBanner("+${coins(it)} coins", board.id) }
                ArcadeButton("NEW ROUND", !action.busy) {
                    round = null
                    action.error = null
                }
            }
        }
        if (resetAvailable && (board != null || !synced) && !action.busy) {
            OutlinedButton(onClick = {
                round = null
                synced = true
                resetAvailable = false
                action.error = null
            }) { Text("Reset") }
        }
        ArcadeError(action.error)
    }
}

@Composable
private fun MineTile(
    modifier: Modifier, row: Int, col: Int, safe: Boolean, mine: Boolean, shielded: Boolean, blast: Boolean,
    dimmed: Boolean, animate: Boolean, enabled: Boolean, onClick: () -> Unit
) {
    val reduced = LocalReducedMotion.current
    val flip = remember { Animatable(if (animate && !reduced) 0f else 180f) }
    LaunchedEffect(animate, reduced) {
        if (animate && !reduced) {
            flip.snapTo(0f)
            flip.animateTo(180f, tween(390))
        } else flip.snapTo(180f)
    }
    val showing = (safe || mine || shielded) && flip.value >= 90f
    val accent = when {
        showing && shielded -> NeonCyan
        showing && mine -> NeonPink
        showing && safe -> NeonEmerald
        else -> Outline
    }
    val shape = RoundedCornerShape(8.dp)
    val state = when {
        shielded -> "shielded mine"
        mine -> "mine"
        safe -> "safe"
        else -> "covered"
    }
    Box(
        modifier.semantics { contentDescription = "Row ${row + 1}, column ${col + 1}, $state" }
            .clip(shape).clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                rotationY = if (animate) if (flip.value < 90f) flip.value else flip.value - 180f else 0f
                cameraDistance = 11 * density
                alpha = if (dimmed) 0.45f else 1f
                this.shape = shape
                clip = true
            }.background(Brush.radialGradient(listOf(accent.copy(alpha = if (blast) .65f else .24f), PanelRaised)))
                .border(1.dp, accent.copy(alpha = if (showing) .78f else .65f), shape),
            contentAlignment = Alignment.Center
        ) {
            if (showing) {
                BamCardSlam(trigger = if (blast) Unit else null, impactColor = NeonPink) {
                    if (shielded) Icon(Icons.Filled.Shield, null, Modifier.fillMaxSize(.55f), tint = NeonCyan)
                    else Canvas(Modifier.fillMaxSize(.68f)) {
                        if (mine) drawArcadeMine(NeonPink)
                        else {
                            drawCircle(NeonEmerald.copy(alpha = .24f), size.minDimension * .5f)
                            arcadePolygon(NeonEmerald, .50f to .06f, .89f to .41f, .50f to .94f, .11f to .41f)
                            arcadePolygon(Color(0xFF218763), .11f to .41f, .89f to .41f, .50f to .94f)
                            arcadePolygon(Color(0xFFC9FFEA), .50f to .06f, .56f to .41f, .11f to .41f)
                        }
                    }
                }
            }
        }
    }
}

/** Uses the shared mute setting and a short, pitched tone so consecutive reveals remain distinct. */
@Composable
internal fun rememberGemStep(): (Int) -> Unit {
    val sound = LocalSoundHaptics.current
    val haptics = LocalHapticFeedback.current
    val muted = sound?.muted?.collectAsStateWithLifecycle()?.value ?: true
    val player = remember { GemStepPlayer() }
    DisposableEffect(player) { onDispose { player.close() } }
    LaunchedEffect(muted) { if (muted) player.stop() }
    return { step ->
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        if (sound != null && !sound.muted.value) player.play(step) { !sound.muted.value }
    }
}

private class GemStepPlayer {
    private val worker = Executors.newSingleThreadExecutor()
    private var track: AudioTrack? = null

    fun play(step: Int, audible: () -> Boolean) {
        worker.execute {
            if (audible()) runCatching {
                val audio = track ?: buildTrack().also { track = it }
                val note = (step - 1).coerceIn(0, Semitones.lastIndex)
                val semitone = Semitones[note]
                if (audio.playState != AudioTrack.PLAYSTATE_STOPPED) audio.stop()
                audio.reloadStaticData()
                audio.setPlaybackRate((SampleRate * exp(semitone * OctaveStep)).toInt())
                audio.play()
            }
        }
    }

    fun stop() {
        worker.execute { runCatching { track?.stop() } }
    }

    fun close() {
        worker.execute { track?.release(); track = null }
        worker.shutdown()
    }

    private fun buildTrack(): AudioTrack {
        val samples = ShortArray(3_360) { index ->
            val seconds = index.toDouble() / SampleRate
            val wave = sin(2 * PI * 523.25 * seconds) + .18 * sin(4 * PI * 523.25 * seconds)
            val envelope = (seconds * 700).coerceAtMost(1.0) * exp(-38 * seconds)
            (wave * envelope * 8_000).toInt().toShort()
        }
        val audio = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SampleRate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(samples.size * Short.SIZE_BYTES)
            .build()
        if (audio.write(samples, 0, samples.size) != samples.size) {
            audio.release()
            error("Could not buffer gem cue")
        }
        return audio
    }

    private companion object {
        const val SampleRate = 24_000
        val OctaveStep = kotlin.math.ln(2.0) / 12
        val Semitones = intArrayOf(0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24)
    }
}
