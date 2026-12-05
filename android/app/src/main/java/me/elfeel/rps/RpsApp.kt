package me.elfeel.rps

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import me.elfeel.rps.data.AppVersion
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.audio.SoundHaptics
import me.elfeel.rps.ui.components.BamImpactStage
import me.elfeel.rps.ui.components.GameBottomDock
import me.elfeel.rps.ui.components.GameTopHud
import me.elfeel.rps.ui.screens.AuthScreen
import me.elfeel.rps.ui.screens.BetsScreen
import me.elfeel.rps.ui.screens.CasinoHubScreen
import me.elfeel.rps.ui.screens.EconomyHubScreen
import me.elfeel.rps.ui.screens.HomeDashboardScreen
import me.elfeel.rps.ui.screens.LeaderboardScreen
import me.elfeel.rps.ui.screens.MarketScreen
import me.elfeel.rps.ui.screens.MinefieldScreen
import me.elfeel.rps.ui.screens.MoreGamesScreen
import me.elfeel.rps.ui.screens.OnboardingScreen
import me.elfeel.rps.ui.screens.ProfileScreen
import me.elfeel.rps.ui.screens.PuzzlesScreen
import me.elfeel.rps.ui.screens.RpsArenaScreen
import me.elfeel.rps.ui.screens.StoreScreen
import me.elfeel.rps.ui.screens.chip
import me.elfeel.rps.ui.theme.RpsTheme

object RpsRoute {
    const val HOME = "home"
    const val LEADERBOARD = "leaderboard"
    const val GAMES = "games"
    const val CASINO = "casino"
    const val MINEFIELD = "minefield"
    const val RPS = "rps"
    const val PUZZLES = "puzzles"
    const val MARKET = "market"
    const val ECONOMY = "economy"
    const val BETS = "bets"
    const val STORE = "store"
    const val PROFILE = "profile"
    const val ONBOARDING = "onboarding"
}

@Composable
fun RpsApp(repository: RpsRepository, sound: SoundHaptics) {
    val authenticated by repository.isAuthenticated.collectAsStateWithLifecycle()
    val server by repository.serverUrl.collectAsStateWithLifecycle()
    val update by repository.updateAvailable.collectAsStateWithLifecycle()
    val lifecycle = LocalLifecycleOwner.current.lifecycle

    LaunchedEffect(lifecycle, server) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            refreshQuietly { repository.checkForUpdate(BuildConfig.VERSION_CODE) }
        }
    }
    LaunchedEffect(lifecycle, authenticated, server) {
        if (authenticated) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            launch { refreshQuietly { repository.refreshUserStats() } }
            while (isActive) {
                refreshQuietly { repository.refreshFeed() }
                delay(30_000)
            }
        }
    }

    RpsTheme {
        CompositionLocalProvider(LocalSoundHaptics provides sound) {
            if (authenticated) {
                PlayerShell(repository, sound, update)
            } else {
                Scaffold { insets ->
                    Column(Modifier.fillMaxSize().padding(insets)) {
                        update?.let { UpdateBanner(it, repository) }
                        AuthScreen(repository, Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun PlayerShell(repository: RpsRepository, sound: SoundHaptics, update: AppVersion?) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val muted by sound.muted.collectAsStateWithLifecycle()
    val currentRoute = backStack?.destination?.route
    var dismissedOnboardingFor by rememberSaveable { mutableStateOf<String?>(null) }
    val onboarding = currentRoute == RpsRoute.ONBOARDING
    val player = stats
    val showTutorial = player != null && !player.onboardingCompleted &&
        dismissedOnboardingFor != player.userId
    LaunchedEffect(currentRoute, showTutorial) {
        if (currentRoute != null && !onboarding && showTutorial) {
            nav.navigate(RpsRoute.ONBOARDING) {
                popUpTo(RpsRoute.HOME)
                launchSingleTop = true
            }
        }
    }
    val selected = when (currentRoute) {
        RpsRoute.CASINO, RpsRoute.MINEFIELD, RpsRoute.RPS, RpsRoute.PUZZLES -> RpsRoute.GAMES
        RpsRoute.BETS, RpsRoute.STORE, null -> RpsRoute.HOME
        else -> currentRoute
    }
    val navigate: (String) -> Unit = { route ->
        nav.navigate(route) { launchSingleTop = true }
    }
    fun selectTab(route: String) {
        val reselecting = selected == route
        nav.navigate(route) {
            popUpTo(RpsRoute.HOME) { saveState = !reselecting }
            launchSingleTop = true
            restoreState = !reselecting
        }
    }
    Scaffold(
        topBar = {
            if (!onboarding) GameTopHud(
                balance = stats?.balance,
                winStreak = stats?.winStreak ?: 0,
                muted = muted,
                onHome = {
                    sound.chip()
                    nav.popBackStack(RpsRoute.HOME, inclusive = false)
                },
                onToggleSound = {
                    sound.setMuted(!muted)
                    sound.chip()
                },
                onProfile = {
                    sound.chip()
                    navigate(RpsRoute.PROFILE)
                }
            )
        },
        bottomBar = {
            if (!onboarding) GameBottomDock(selected, sound, ::selectTab)
        }
    ) { insets ->
        Column(Modifier.fillMaxSize().padding(insets).consumeWindowInsets(insets)) {
            update?.let { UpdateBanner(it, repository) }
            BamImpactStage(Modifier.fillMaxWidth().weight(1f)) {
                NavHost(nav, startDestination = RpsRoute.HOME, modifier = Modifier.fillMaxSize()) {
                    composable(RpsRoute.HOME) { HomeDashboardScreen(repository, navigate) }
                    composable(RpsRoute.LEADERBOARD) { LeaderboardScreen(repository) }
                    composable(RpsRoute.GAMES) { MoreGamesScreen(repository, navigate) }
                    composable(RpsRoute.CASINO) { CasinoHubScreen(repository, navigate) }
                    composable(RpsRoute.MINEFIELD) { MinefieldScreen(repository) }
                    composable(RpsRoute.RPS) { RpsArenaScreen(repository) }
                    composable(RpsRoute.PUZZLES) { PuzzlesScreen(repository) }
                    composable(RpsRoute.MARKET) { MarketScreen(repository, navigate) }
                    composable(RpsRoute.ECONOMY) { EconomyHubScreen(repository) }
                    composable(RpsRoute.BETS) { BetsScreen(repository) }
                    composable(RpsRoute.STORE) { StoreScreen(repository) }
                    composable(RpsRoute.PROFILE) { ProfileScreen(repository) }
                    composable(RpsRoute.ONBOARDING) {
                        OnboardingScreen(repository) {
                            dismissedOnboardingFor = repository.userStats.value?.userId
                            nav.navigate(RpsRoute.GAMES) {
                                popUpTo(RpsRoute.HOME)
                                launchSingleTop = true
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun UpdateBanner(version: AppVersion, repository: RpsRepository) {
    val uriHandler = LocalUriHandler.current
    val downloadUrl = repository.resolveUpdateUrl(version)
    var downloadError by remember(version, downloadUrl) { mutableStateOf(false) }
    val required = version.minSupportedVersionCode > BuildConfig.VERSION_CODE
    Surface(color = MaterialTheme.colorScheme.tertiaryContainer, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(if (required) "Update required · ${version.versionName}" else "RPS ${version.versionName} is available",
                style = MaterialTheme.typography.titleSmall)
            if (version.releaseNotes.isNotBlank()) {
                Text(version.releaseNotes, style = MaterialTheme.typography.bodySmall, maxLines = 2,
                    overflow = TextOverflow.Ellipsis)
            }
            if (downloadUrl != null) {
                TextButton(onClick = {
                    downloadError = runCatching { uriHandler.openUri(downloadUrl) }.isFailure
                }) { Text("Download update") }
            }
            if (downloadError || downloadUrl == null) {
                Text("The download could not be opened.", color = MaterialTheme.colorScheme.error)
            }
        }
    }
}

private suspend fun refreshQuietly(block: suspend () -> Unit) {
    try {
        block()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        // Keep the last successful state during a connection interruption.
    }
}
