package me.elfeel.rps.ui.theme

import android.animation.ValueAnimator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

val LocalReducedMotion = staticCompositionLocalOf { false }

private val RpsColors = darkColorScheme(
    primary = NeonCyan,
    onPrimary = Color(0xFF00262A),
    primaryContainer = Color(0xFF113740),
    onPrimaryContainer = NeonCyan,
    secondary = NeonPink,
    onSecondary = Color(0xFF3D0926),
    secondaryContainer = Color(0xFF43203A),
    onSecondaryContainer = NeonPink,
    tertiary = NeonAmber,
    onTertiary = Color(0xFF382400),
    background = Obsidian,
    onBackground = Ink,
    surface = Panel,
    onSurface = Ink,
    surfaceVariant = PanelRaised,
    onSurfaceVariant = MutedInk,
    outline = Outline,
    outlineVariant = Color(0xFF29354B),
    error = Color(0xFFFF939E),
    onError = Color(0xFF460610)
)

@Composable
fun RpsTheme(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalReducedMotion provides !ValueAnimator.areAnimatorsEnabled()) {
        MaterialTheme(colorScheme = RpsColors, content = content)
    }
}
