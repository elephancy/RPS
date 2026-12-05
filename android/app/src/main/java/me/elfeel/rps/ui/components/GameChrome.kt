package me.elfeel.rps.ui.components

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import me.elfeel.rps.RpsRoute
import me.elfeel.rps.ui.audio.SoundHaptics
import me.elfeel.rps.ui.screens.RpsMark
import me.elfeel.rps.ui.screens.chip
import me.elfeel.rps.ui.theme.*

private data class DockTab(val route: String, val label: String, val icon: ImageVector)

private val dockTabs = listOf(
    DockTab(RpsRoute.HOME, "Home", Icons.Filled.Home),
    DockTab(RpsRoute.ECONOMY, "Packs", Icons.Filled.AutoAwesome),
    DockTab(RpsRoute.GAMES, "PLAY", Icons.Filled.SportsEsports),
    DockTab(RpsRoute.MARKET, "Market", Icons.AutoMirrored.Filled.TrendingUp),
    DockTab(RpsRoute.LEADERBOARD, "Ranks", Icons.Filled.EmojiEvents)
)

@Composable
fun GameBottomDock(selectedRoute: String?, sound: SoundHaptics, onSelect: (String) -> Unit) {
    val frame = RoundedCornerShape(23.dp)
    Box(
        Modifier.fillMaxWidth().background(Obsidian).navigationBarsPadding()
            .padding(start = 10.dp, end = 10.dp, bottom = 5.dp)
    ) {
        Box(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(66.dp)
                .background(Brush.verticalGradient(listOf(Color(0xFF31384D), Color(0xFF171D2B), Obsidian)), frame)
                .border(1.dp, Brush.horizontalGradient(listOf(
                    NeonPink.copy(alpha = 0.52f), Outline, NeonCyan.copy(alpha = 0.55f)
                )), frame)
        ) {
            Box(
                Modifier.align(Alignment.TopCenter).padding(horizontal = 24.dp)
                    .fillMaxWidth().height(1.dp)
                    .background(Brush.horizontalGradient(listOf(
                        Color.Transparent, NeonPink.copy(alpha = .62f), NeonCyan.copy(alpha = .62f), Color.Transparent
                    )))
            )
        }
        Row(Modifier.fillMaxWidth().selectableGroup(), verticalAlignment = Alignment.Bottom) {
            dockTabs.forEach { tab ->
                DockSlot(tab, selectedRoute == tab.route, Modifier.weight(1f)) {
                    sound.chip()
                    onSelect(tab.route)
                }
            }
        }
    }
}

@Composable
private fun DockSlot(tab: DockTab, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val play = tab.route == RpsRoute.GAMES
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        if (pressed) .89f else 1f,
        if (LocalReducedMotion.current) snap() else spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium),
        label = "Dock press"
    )
    val accent = if (play) NeonPink else NeonCyan
    val ink = if (selected || play) Ink else MutedInk
    Box(
        modifier.heightIn(min = if (play) 90.dp else 66.dp)
            .selectable(selected, interactionSource = interaction, indication = null, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.BottomCenter
    ) {
        if (selected) {
            Canvas(Modifier.fillMaxWidth().height(58.dp)) {
                val floor = Offset(center.x, size.height - 4.dp.toPx())
                drawCircle(
                    Brush.radialGradient(listOf(accent.copy(alpha = .39f), Color.Transparent), floor, size.width * .59f),
                    radius = size.width * .59f, center = floor
                )
                drawLine(accent.copy(alpha = .82f), floor - Offset(9.dp.toPx(), 0f),
                    floor + Offset(9.dp.toPx(), 0f), strokeWidth = 2.dp.toPx())
            }
        }
        Column(
            Modifier.padding(bottom = if (play) 10.dp else 13.dp).graphicsLayer {
                scaleX = scale
                scaleY = scale
            },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(1.dp)
        ) {
            if (play) {
                Box(Modifier.size(63.dp), contentAlignment = Alignment.Center) {
                    ArenaMedallion(Modifier.matchParentSize(), selected)
                    Icon(tab.icon, null, Modifier.size(29.dp).offset(y = (-2).dp), tint = Color.White)
                }
            } else {
                Icon(tab.icon, null, Modifier.size(23.dp), tint = if (selected) accent else ink)
            }
            Text(tab.label, color = ink, fontSize = if (play) 12.sp else 10.sp,
                fontWeight = if (selected || play) FontWeight.Black else FontWeight.SemiBold,
                maxLines = 1, letterSpacing = if (play) 1.3.sp else .15.sp)
        }
    }
}

@Composable
private fun ArenaMedallion(modifier: Modifier, selected: Boolean) {
    Canvas(modifier) {
        fun shield(inset: Float) = Path().apply {
            val span = 1f - 2f * inset
            fun x(value: Float) = size.width * (inset + value * span)
            fun y(value: Float) = size.height * (inset + value * span)
            moveTo(x(.5f), y(.03f))
            lineTo(x(.94f), y(.23f))
            lineTo(x(.94f), y(.67f))
            lineTo(x(.5f), y(.98f))
            lineTo(x(.06f), y(.67f))
            lineTo(x(.06f), y(.23f))
            close()
        }
        drawCircle(Brush.radialGradient(listOf(NeonPink.copy(alpha = if (selected) .62f else .37f), Color.Transparent),
            radius = size.width * .61f), radius = size.width * .61f)
        drawPath(shield(0f), Brush.linearGradient(listOf(NeonPink, Color(0xFF343852), NeonCyan)))
        drawPath(shield(.045f), Brush.verticalGradient(listOf(Color(0xFF592D65), Color(0xFF252042), Obsidian)))
        drawPath(shield(.12f), Brush.linearGradient(listOf(NeonPink.copy(alpha = .47f), NeonCyan.copy(alpha = .46f))),
            style = Stroke(1.dp.toPx()))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun GameTopHud(
    balance: Double?,
    winStreak: Int,
    muted: Boolean,
    onHome: () -> Unit,
    onToggleSound: () -> Unit,
    onProfile: () -> Unit
) {
    val capsule = RoundedCornerShape(50)
    Row(
        Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(PanelRaised, Obsidian)))
            .statusBarsPadding().padding(horizontal = 8.dp, vertical = 5.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconActionChip("Home", onHome) { RpsMark(Modifier.size(34.dp)) }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            if (balance == null) {
                Text("RPS", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Black)
            } else {
                FlowRow(
                    Modifier.background(Brush.verticalGradient(listOf(Color(0xFF1C2435), Obsidian)), capsule)
                        .border(1.dp, Brush.horizontalGradient(listOf(NeonAmber.copy(alpha = .69f), Outline)), capsule)
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    RollingCoinCounter(balance, Modifier.align(Alignment.CenterVertically))
                    if (winStreak >= 2) {
                        Row(
                            Modifier.align(Alignment.CenterVertically).background(NeonPink.copy(alpha = .15f), capsule)
                                .padding(horizontal = 4.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Filled.LocalFireDepartment, null, Modifier.size(13.dp), tint = NeonPink)
                            Text("HOT x$winStreak", color = NeonAmber, fontSize = 9.sp,
                                fontWeight = FontWeight.Black, maxLines = 1)
                        }
                    }
                }
            }
        }
        IconActionChip(
            icon = if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
            contentDescription = if (muted) "Unmute sound" else "Mute sound",
            onClick = onToggleSound,
            tint = if (muted) MutedInk else NeonCyan
        )
        IconActionChip(Icons.Filled.Person, "Profile", onProfile, tint = NeonPink)
    }
}
