package me.elfeel.rps.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.theme.LocalReducedMotion
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald
import me.elfeel.rps.ui.theme.NeonPink
import me.elfeel.rps.ui.theme.Ink
import me.elfeel.rps.ui.theme.Obsidian
import me.elfeel.rps.ui.theme.Outline
import me.elfeel.rps.ui.theme.PanelRaised
import java.text.NumberFormat
import kotlin.math.abs
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin

private val LocalBamImpact = staticCompositionLocalOf<() -> Unit> { {} }

@Composable
fun IconActionChip(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    showBadge: Boolean = false,
    tint: Color = Ink
) {
    IconActionChip(contentDescription, onClick, modifier, enabled, showBadge) {
        Icon(icon, null, Modifier.size(21.dp), tint = tint.copy(alpha = if (enabled) 1f else .43f))
    }
}

@Composable
fun IconActionChip(
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    showBadge: Boolean = false,
    content: @Composable () -> Unit
) {
    Box(
        modifier.size(48.dp).clip(CircleShape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center
    ) {
        Box(
            Modifier.size(40.dp)
                .background(Brush.verticalGradient(listOf(PanelRaised, Obsidian)), CircleShape)
                .border(1.dp, Outline, CircleShape),
            contentAlignment = Alignment.Center
        ) { content() }
        if (showBadge) {
            Box(Modifier.align(Alignment.TopEnd).padding(5.dp).size(9.dp)
                .background(NeonPink, CircleShape).border(1.dp, Obsidian, CircleShape))
        }
    }
}

@Composable
fun HeraldicBadgeArt(
    tier: String,
    memberSlug: String,
    rarityColor: Color,
    modifier: Modifier = Modifier
) {
    val identity = remember(tier, memberSlug) { "$tier/$memberSlug".hashCode().toUInt() }
    Canvas(modifier) {
        val unit = size.minDimension
        drawCircle(
            Brush.radialGradient(listOf(rarityColor.copy(alpha = .31f), Color.Transparent),
                center = center, radius = unit * .49f),
            radius = unit * .49f
        )
        val sides = 5 + (identity % 4u).toInt()
        fun frame(radius: Float): Path = Path().apply {
            repeat(sides) { i ->
                val angle = 2 * PI * i / sides - PI / 2
                val x = center.x + cos(angle).toFloat() * radius
                val y = center.y + sin(angle).toFloat() * radius
                if (i == 0) moveTo(x, y) else lineTo(x, y)
            }
            close()
        }
        drawPath(frame(unit * .455f), rarityColor.copy(alpha = .65f), style = Stroke(1.dp.toPx()))
        drawPath(frame(unit * .42f), Brush.linearGradient(listOf(PanelRaised, Obsidian, rarityColor.copy(alpha = .38f))))
        drawPath(frame(unit * .38f), rarityColor.copy(alpha = .35f), style = Stroke(1.dp.toPx()))
        val crestRadius = unit * .24f
        val emblem = when ((identity shr 3) % 4u) {
            0u -> crestPath(center, crestRadius, .8f)
            1u -> crestPath(center, crestRadius, 1.05f)
            2u -> crestPath(center, crestRadius, .55f)
            else -> crestPath(center, crestRadius, .9f)
        }
        drawPath(emblem, Brush.linearGradient(listOf(Ink, rarityColor),
            start = center - Offset(unit * .22f, unit * .23f), end = center + Offset(unit * .18f, unit * .18f)))
        repeat(5) { i ->
            if (((identity shr (i + 6)) and 1u) == 1u || i == 2) {
                drawCircle(rarityColor, unit * .014f, center + Offset((i - 2) * unit * .067f, unit * .29f))
            }
        }
    }
}

private fun crestPath(center: Offset, radius: Float, brow: Float): Path = Path().apply {
    fun x(value: Float) = center.x + radius * value
    fun y(value: Float) = center.y + radius * value
    moveTo(x(0f), y(-brow))
    lineTo(x(.79f), y(-.50f))
    lineTo(x(.96f), y(.03f))
    lineTo(x(.59f), y(.28f))
    lineTo(x(.29f), y(.03f))
    lineTo(x(.26f), y(.65f))
    quadraticTo(x(.19f), y(.96f), x(-.24f), y(.89f))
    lineTo(x(-.49f), y(.55f))
    lineTo(x(-.29f), y(.45f))
    quadraticTo(x(-.12f), y(.68f), x(-.08f), y(.43f))
    lineTo(x(-.17f), y(.01f))
    lineTo(x(-.56f), y(.28f))
    lineTo(x(-.97f), y(.03f))
    lineTo(x(-.80f), y(-.52f))
    close()
}

@Composable
fun FoilPackRipper(
    onRipped: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true
) {
    val reducedMotion = LocalReducedMotion.current
    val sound = LocalSoundHaptics.current
    val ripCallback by rememberUpdatedState(onRipped)
    var ripped by remember { mutableStateOf(false) }
    var cut by remember { mutableStateOf<Pair<Float, Float>?>(null) }
    val burst = remember { Animatable(0f) }
    LaunchedEffect(ripped) {
        if (ripped) {
            sound?.gemChime()
            if (!reducedMotion) burst.animateTo(1f, tween(285, easing = FastOutSlowInEasing))
            ripCallback()
        }
    }
    val enabledNow = enabled && !ripped
    Box(
        modifier.aspectRatio(.82f).clip(RoundedCornerShape(18.dp))
            .clickable(enabled = enabledNow, role = Role.Button, onClickLabel = "Rip starter pack") { ripped = true }
            .semantics { contentDescription = "Foil starter pack" }
            .pointerInput(enabledNow) {
                if (!enabledNow) return@pointerInput
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val seam = size.height * PackSeam
                    if (abs(down.position.y - seam) > 26.dp.toPx()) return@awaitEachGesture
                    val start = (down.position.x / size.width).coerceIn(.03f, .97f)
                    var ripping = false
                    try {
                        do {
                            val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id }
                            if (change == null || change.isConsumed || !change.pressed) break
                            if (abs(change.position.y - seam) > 34.dp.toPx()) break
                            val deltaX = abs(change.position.x - down.position.x)
                            val deltaY = abs(change.position.y - down.position.y)
                            if (!ripping && deltaY > viewConfiguration.touchSlop && deltaY >= deltaX) break
                            if (ripping || deltaX > viewConfiguration.touchSlop && deltaX > deltaY) {
                                ripping = true
                                change.consume()
                                val end = (change.position.x / size.width).coerceIn(.03f, .97f)
                                cut = start to end
                                if (abs(end - start) >= .43f) {
                                    ripped = true
                                    break
                                }
                            }
                        } while (true)
                    } finally {
                        cut = null
                    }
                }
            },
        contentAlignment = Alignment.Center
    ) {
        Canvas(Modifier.matchParentSize()) { drawPackFoil(cut, ripped, burst.value) }
        HeraldicBadgeArt("Starter", "rps-elephant", NeonPink, Modifier.fillMaxWidth(.61f).aspectRatio(1f))
        ImpactShockwave(if (ripped) burst.value else 1f, NeonCyan, Modifier.matchParentSize())
    }
}

private const val PackSeam = .19f

private fun DrawScope.drawPackFoil(cut: Pair<Float, Float>?, ripped: Boolean, burst: Float) {
    val w = size.width
    val h = size.height
    val seam = h * PackSeam
    val lip = w * .04f
    val edge = Brush.linearGradient(listOf(NeonPink, Color(0xFF25233D), NeonCyan, NeonPink))
    val wrapper = Path().apply {
        moveTo(lip, seam)
        lineTo(w - lip, seam)
        lineTo(w - lip, h - lip * 2)
        lineTo(w - lip * 2, h - lip)
        lineTo(lip * 2, h - lip)
        lineTo(lip, h - lip * 2)
        close()
    }
    drawPath(wrapper, Brush.linearGradient(listOf(
        Color(0xFF1A2133), Color(0xFF654C81), Color(0xFF25243C), Obsidian, Color(0xFF274452)
    )))
    drawPath(wrapper, edge, style = Stroke(2.dp.toPx()))
    val ridges = Brush.horizontalGradient(listOf(Obsidian, NeonPink.copy(alpha = .54f), Ink,
        Color(0xFF574068), NeonCyan.copy(alpha = .76f), Obsidian))
    fun seal(top: Float, height: Float) {
        drawRoundRect(ridges, Offset(lip, top), Size(w - 2 * lip, height), CornerRadius(4.dp.toPx()))
        repeat(20) { mark ->
            val x = lip + (mark + .5f) * (w - 2 * lip) / 20
            drawLine(Obsidian.copy(alpha = .47f), Offset(x, top + 2.dp.toPx()),
                Offset(x, top + height - 2.dp.toPx()), strokeWidth = 1.dp.toPx())
        }
    }
    translate(top = -seam * .72f * burst) { seal(lip, seam - lip) }
    seal(h * .89f, h * .065f)
    drawLine(NeonCyan.copy(alpha = .68f), Offset(lip, seam), Offset(w - lip, seam), 1.dp.toPx())
    if (cut != null || ripped) {
        val start = Offset(w * (cut?.first ?: .04f), seam)
        val tip = Offset(w * (cut?.second ?: .96f), seam)
        val opacity = if (ripped) 1f - burst else 1f
        drawLine(NeonPink.copy(alpha = .43f * opacity), start, tip, 10.dp.toPx(), StrokeCap.Round)
        drawLine(Ink.copy(alpha = opacity), start, tip, 2.dp.toPx(), StrokeCap.Round)
        drawCircle(NeonCyan.copy(alpha = opacity), 4.dp.toPx(), tip)
        if (ripped) drawCircle(
            Brush.radialGradient(listOf(Ink.copy(alpha = .8f * opacity), Color.Transparent),
                center = Offset(w * .5f, seam), radius = w * .56f),
            radius = w * .56f, center = Offset(w * .5f, seam)
        )
    }
}

@Composable
internal fun BamImpactStage(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val reducedMotion = LocalReducedMotion.current
    val shake = remember { Animatable(1f) }
    var impacts by remember { mutableIntStateOf(0) }
    val onImpact = remember { { impacts += 1 } }
    LaunchedEffect(impacts, reducedMotion) {
        if (reducedMotion) {
            shake.snapTo(1f)
        } else if (impacts > 0) {
            shake.snapTo(0f)
            shake.animateTo(1f, tween(230))
        }
    }
    Box(modifier.graphicsLayer {
        translationX = sin(shake.value * 26f) * (1f - shake.value) * 4.dp.toPx()
    }) {
        CompositionLocalProvider(LocalBamImpact provides onImpact, content = content)
    }
}

@Composable
fun BamCardSlam(
    trigger: Any? = Unit,
    modifier: Modifier = Modifier,
    impactColor: Color = NeonCyan,
    onImpact: () -> Unit = {},
    content: @Composable BoxScope.() -> Unit
) {
    val reduceMotion = LocalReducedMotion.current
    val sound = LocalSoundHaptics.current
    val shakeStage = LocalBamImpact.current
    val impactCallback by rememberUpdatedState(onImpact)
    val scale = remember { Animatable(if (!reduceMotion && trigger != null) 1.38f else 1f) }
    val wave = remember { Animatable(1f) }
    LaunchedEffect(trigger, reduceMotion) {
        if (reduceMotion || trigger == null) {
            scale.snapTo(1f)
            wave.snapTo(1f)
            if (trigger != null) {
                sound?.cardSlam()
                impactCallback()
            }
            return@LaunchedEffect
        }

        wave.snapTo(1f)
        scale.snapTo(1.38f)
        scale.animateTo(0.94f, tween(125, easing = FastOutSlowInEasing))
        sound?.cardSlam()
        shakeStage()
        impactCallback()
        coroutineScope {
            launch {
                wave.snapTo(0f)
                wave.animateTo(1f, tween(390))
            }
            launch { scale.animateTo(1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium)) }
        }
    }

    Box(modifier, contentAlignment = Alignment.Center) {
        Box(Modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
            translationX = (sin(wave.value * 50) * (1f - wave.value) * 5.dp.toPx())
            translationY = -(scale.value - 1f) * 22.dp.toPx()
        }, content = content)
        ShockwaveCanvas({ wave.value }, impactColor, Modifier.matchParentSize())
    }
}

@Composable
fun ImpactShockwave(progress: Float, color: Color = NeonCyan, modifier: Modifier = Modifier) {
    ShockwaveCanvas({ progress }, color, modifier)
}

@Composable
private fun ShockwaveCanvas(progress: () -> Float, color: Color, modifier: Modifier) {
    if (LocalReducedMotion.current) return
    Canvas(modifier) {
        val fraction = progress().coerceIn(0f, 1f)
        if (fraction == 1f) return@Canvas
        val radius = size.minDimension * (0.25f + 0.63f * fraction)
        val opacity = (1f - fraction) * (1f - fraction)
        drawCircle(color.copy(alpha = 0.86f * opacity), radius, style = Stroke(2.5.dp.toPx()))
        drawCircle(color.copy(alpha = 0.36f * opacity), radius * 0.76f, style = Stroke(1.dp.toPx()))
    }
}

@Composable
fun HolographicFoilCard(
    modifier: Modifier = Modifier,
    rarityColor: Color = NeonAmber,
    cornerRadius: Dp = 18.dp,
    animateSheen: Boolean = true,
    content: @Composable BoxScope.() -> Unit
) {
    val reduceMotion = LocalReducedMotion.current
    val sweep = remember { Animatable(-0.7f) }
    var touch by remember { mutableStateOf(Offset.Zero) }
    LaunchedEffect(animateSheen, reduceMotion) {
        while (animateSheen && !reduceMotion && isActive) {
            sweep.snapTo(-0.7f)
            sweep.animateTo(1.7f, tween(1100))
            delay(4200)
        }
    }

    val interact = if (reduceMotion) Modifier else Modifier.pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            fun tilt(position: Offset): Offset = Offset(
                ((position.x / size.width.coerceAtLeast(1)) - 0.5f).coerceIn(-0.5f, 0.5f),
                ((position.y / size.height.coerceAtLeast(1)) - 0.5f).coerceIn(-0.5f, 0.5f)
            )
            touch = tilt(down.position)
            try {
                do {
                    val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id }
                    if (change?.pressed == true) touch = tilt(change.position)
                } while (change?.pressed == true)
            } finally {
                touch = Offset.Zero
            }
        }
    }
    val shape = RoundedCornerShape(cornerRadius)
    Box(
        modifier.then(interact).graphicsLayer {
            if (!reduceMotion) {
                rotationX = -touch.y * 16f
                rotationY = touch.x * 16f
                cameraDistance = 32.dp.toPx()
            }
        }.clip(shape).background(MaterialTheme.colorScheme.surfaceVariant)
    ) {
        content()
        Canvas(Modifier.matchParentSize()) {
            val stroke = 1.5.dp.toPx()
            val inset = Offset(stroke / 2f, stroke / 2f)
            val bounds = Size((size.width - stroke).coerceAtLeast(0f), (size.height - stroke).coerceAtLeast(0f))
            val corners = CornerRadius(cornerRadius.toPx())
            drawRoundRect(rarityColor.copy(alpha = 0.78f), inset, bounds, corners, style = Stroke(stroke))
            if (animateSheen && !reduceMotion) {
                val x = size.width * sweep.value
                val band = Brush.linearGradient(
                    listOf(Color.Transparent, NeonCyan.copy(alpha = 0.19f), Color.White.copy(alpha = 0.38f),
                        NeonPink.copy(alpha = 0.21f), Color.Transparent),
                    start = Offset(x - size.width * 0.28f, size.height * 0.25f),
                    end = Offset(x + size.width * 0.28f, size.height * 0.75f)
                )
                drawRoundRect(band, cornerRadius = corners, alpha = 0.53f)
                drawRoundRect(band, inset, bounds, corners, style = Stroke(stroke * 2f))
            }
        }
    }
}

@Composable
fun RollingCoinCounter(balance: Number, modifier: Modifier = Modifier) {
    val target = balance.toDouble()
    val reducedMotion = LocalReducedMotion.current
    val formatter = remember { NumberFormat.getNumberInstance().apply { maximumFractionDigits = 2 } }
    var shown by remember { mutableDoubleStateOf(target) }
    var delta by remember { mutableDoubleStateOf(0.0) }
    val travel = remember { Animatable(1f) }
    val pulse = remember { Animatable(1f) }
    val formatted by remember { derivedStateOf { formatter.format(shown) } }

    LaunchedEffect(target, reducedMotion) {
        val from = shown
        if (from == target || reducedMotion) {
            shown = target
            delta = 0.0
            pulse.snapTo(1f)
            return@LaunchedEffect
        }

        delta = target - from
        travel.snapTo(0f)
        coroutineScope {
            launch {
                pulse.snapTo(if (delta > 0) 1.17f else 0.93f)
                pulse.animateTo(1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium))
            }
            launch {
                val ticks = abs(target - from).coerceIn(1.0, 32.0)
                val count = Animatable(0f)
                count.animateTo(1f, tween(460, easing = FastOutSlowInEasing)) {
                    val step = floor(value * ticks) / ticks
                    shown = from + (target - from) * step
                }
                shown = target
            }
            launch { travel.animateTo(1f, tween(720)) }
        }
        delta = 0.0
    }

    Box(modifier.clearAndSetSemantics { contentDescription = "${formatter.format(target)} coins" }) {
        Row(
            Modifier.graphicsLayer {
                scaleX = pulse.value
                scaleY = pulse.value
                translationX = if (delta < 0) sin(travel.value * 47f) * (1f - travel.value) * 4.dp.toPx() else 0f
            },
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Canvas(Modifier.size(13.dp)) {
                drawCircle(NeonAmber.copy(alpha = 0.21f))
                drawCircle(NeonAmber, style = Stroke(1.2.dp.toPx()))
                drawLine(NeonAmber, center.copy(y = center.y - 2.dp.toPx()), center.copy(y = center.y + 2.dp.toPx()),
                    strokeWidth = 1.5.dp.toPx())
            }
            Text(formatted, color = NeonAmber, maxLines = 1, fontWeight = FontWeight.SemiBold,
                style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum", textMotion = TextMotion.Animated))
        }
        if (delta != 0.0 && !reducedMotion) {
            val color = if (delta > 0) NeonEmerald else NeonPink
            Surface(
                modifier = Modifier.align(Alignment.BottomCenter).graphicsLayer {
                    alpha = (1f - travel.value) * 0.98f
                    translationY = (4 + 19 * travel.value).dp.toPx()
                },
                shape = RoundedCornerShape(8.dp),
                color = MaterialTheme.colorScheme.surfaceVariant
            ) {
                Text((if (delta > 0) "+" else "") + formatter.format(delta), Modifier.padding(horizontal = 4.dp),
                    color = color, maxLines = 1, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

@Composable
fun QuickBetBar(
    value: Int,
    onChange: (Int) -> Unit,
    balance: Number,
    modifier: Modifier = Modifier,
    min: Int = 10,
    max: Int = 100_000,
    lastBet: Int? = null,
    disabled: Boolean = false
) {
    require(min > 0 && max >= min)
    val cap = balance.toDouble().toInt().coerceIn(0, max)
    val current = value.coerceAtLeast(0).toLong()
    val presets = listOf(
        "Min" to min.toLong(),
        "1/2" to current / 2,
        "2x" to current * 2,
        "+100" to current + 100,
        "+1k" to current + 1_000,
        "10%" to (balance.toDouble() * 0.1).toLong(),
        "Max" to cap.toLong(),
        "Rebet" to lastBet?.toLong()
    )
    val sound = LocalSoundHaptics.current
    val haptics = LocalHapticFeedback.current
    LazyRow(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        items(presets, key = { it.first }) { (label, amount) ->
            OutlinedButton(
                enabled = !disabled && cap >= min && amount != null,
                onClick = {
                    val wager = checkNotNull(amount).coerceIn(min.toLong(), cap.toLong()).toInt()
                    if (sound == null) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    else sound.wheelTick()
                    onChange(wager)
                }
            ) {
                Text(label, color = if (label == "Max" && !disabled && cap >= min) NeonPink else Color.Unspecified)
            }
        }
    }
}
