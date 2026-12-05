package me.elfeel.rps.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsBot
import me.elfeel.rps.data.RpsInvite
import me.elfeel.rps.data.RpsPlayRequest
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.UserSummary
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.ImpactShockwave
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*

private enum class DuelPick(val wire: String, val label: String, val accent: Color) {
    Rock("rock", "Rock", NeonCyan),
    Paper("paper", "Paper", NeonAmber),
    Scissors("scissors", "Scissors", NeonPink);

    fun beats(other: DuelPick) = when (this) {
        Rock -> other == Scissors
        Paper -> other == Rock
        Scissors -> other == Paper
    }
}

private data class DuelReveal(
    val player: DuelPick, val opponent: DuelPick, val name: String, val quip: String?, val payout: Double?
)

@Composable
fun RpsArenaScreen(repository: RpsRepository) {
    val sound = LocalSoundHaptics.current
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val balance = stats?.balance ?: 0.0
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val action = rememberArcadeAction()
    var botMode by rememberSaveable { mutableStateOf(true) }
    var selectedBot by rememberSaveable { mutableStateOf("") }
    var username by rememberSaveable { mutableStateOf("") }
    var bet by rememberSaveable { mutableIntStateOf(100) }
    var lastBet by rememberSaveable { mutableStateOf<Int?>(null) }
    var bots by remember { mutableStateOf<List<RpsBot>>(emptyList()) }
    var invites by remember { mutableStateOf<List<RpsInvite>>(emptyList()) }
    var inviteId by rememberSaveable { mutableStateOf<String?>(null) }
    var botError by remember { mutableStateOf<String?>(null) }
    var inviteError by remember { mutableStateOf<String?>(null) }
    var invitesLoaded by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var found by remember { mutableStateOf<List<UserSummary>>(emptyList()) }
    var pendingPlayer by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingSince by rememberSaveable { mutableLongStateOf(0L) }
    var pendingExpiry by rememberSaveable { mutableLongStateOf(0L) }
    var pendingBuyIn by rememberSaveable { mutableStateOf<Double?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var reveal by remember { mutableStateOf<DuelReveal?>(null) }
    var round by remember { mutableIntStateOf(0) }
    var refresh by remember { mutableIntStateOf(0) }
    val scroll = rememberScrollState()
    val reduced = LocalReducedMotion.current

    LaunchedEffect(round) {
        if (round > 0) {
            if (reduced) scroll.scrollTo(0) else scroll.animateScrollTo(0)
        }
    }

    fun showDuel(player: String?, opponent: String?, name: String, quip: String?, payout: Double?) {
        val ownPick = DuelPick.entries.firstOrNull { it.wire == player } ?: return
        val theirPick = DuelPick.entries.firstOrNull { it.wire == opponent } ?: return
        reveal = DuelReveal(ownPick, theirPick, name, quip, payout)
        round++
        if (ownPick.beats(theirPick)) sound?.coinCascade()
    }

    LaunchedEffect(repository, refresh) {
        try {
            bots = repository.read { getRpsBots() }
            if (bots.none { it.name == selectedBot }) selectedBot = bots.firstOrNull()?.name.orEmpty()
            botError = null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            botError = failure.arcadeMessage()
        }
    }

    LaunchedEffect(repository, lifecycle, refresh) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                try {
                    invites = repository.read { getRpsInvites() }
                    invitesLoaded = true
                    inviteError = null
                    if (inviteId != null && invites.none { it.id == inviteId } && !action.busy) {
                        inviteId = null
                        username = ""
                        note = "Invite expired"
                    }
                    val opponent = pendingPlayer
                    if (opponent != null && !action.busy) {
                        val match = repository.read { getRpsHistory() }.firstOrNull {
                            it.opponent.equals(opponent, ignoreCase = true) &&
                                (epoch(it.playedAt) ?: 0L) >= pendingSince && it.buyIn == pendingBuyIn
                        }
                        if (match != null && pendingPlayer == opponent && !action.busy) {
                            repository.refreshUserStats()
                            showDuel(match.yourPick, match.theirPick, opponent, null, null)
                            note = null
                            pendingPlayer = null
                        } else if (System.currentTimeMillis() > pendingExpiry) {
                            pendingPlayer = null
                            note = "Challenge expired."
                        }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    inviteError = failure.arcadeMessage()
                }
                delay(8_000)
            }
        }
    }

    LaunchedEffect(repository, username, botMode) {
        found = emptyList()
        searchError = null
        val query = username.trim()
        if (botMode || query.length < 2) return@LaunchedEffect
        delay(300)
        try {
            found = repository.read { searchUsers(query) }.filterNot { it.username.equals(stats?.username, ignoreCase = true) }.take(8)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            searchError = failure.arcadeMessage()
        }
    }

    val invite = if (botMode) null else if (inviteId != null) invites.firstOrNull { it.id == inviteId }
    else invites.firstOrNull { it.fromUsername.equals(username.trim(), ignoreCase = true) }
    val opponent = invite?.fromUsername ?: if (botMode) selectedBot else username.trim()
    val wager = invite?.buyIn ?: bet.toDouble()
    val available = !action.busy && opponent.isNotBlank() && wager in 1.0..100_000.0 && wager <= balance &&
        !opponent.equals(stats?.username, ignoreCase = true) && (inviteId == null || invite != null) &&
        (botMode || invitesLoaded && (pendingPlayer == null || invite != null))

    fun choose(pick: DuelPick) = action.run {
        reveal = null
        note = null
        val sent = System.currentTimeMillis()
        if (!botMode && invite == null) {
            val current = repository.read { getRpsInvites() }
            invites = current
            val incoming = current.firstOrNull { it.fromUsername.equals(opponent, ignoreCase = true) }
            if (incoming != null) {
                inviteId = incoming.id
                return@run
            }
        }
        val response = try {
            repository.mutate {
                if (invite == null) playRps(RpsPlayRequest(opponent, wager, pick.wire, opponentType = if (botMode) "bot" else "user"))
                else playRps(RpsPlayRequest(invite.fromUsername, invite.buyIn, pick.wire, inviteId = invite.inviteId))
            }
        } catch (failure: RpsApiException) {
            if (invite != null && failure.status == 409) {
                inviteId = null
                username = ""
                invites = invites.filterNot { it.id == invite.id }
                refresh++
            }
            throw failure
        }
        if (invite == null) lastBet = bet
        if (response.userPick != null && response.oppPick != null) {
            inviteId = null
            if (invite != null) {
                invites = invites.filterNot { it.id == invite.id }
                username = ""
                refresh++
            }
            if (pendingPlayer.equals(opponent, ignoreCase = true)) pendingPlayer = null
            showDuel(response.userPick, response.oppPick, response.opponent ?: opponent, response.quip, response.payout)
        } else {
            inviteId = null
            pendingExpiry = epoch(response.expiresAt) ?: sent + 86_400_000L
            pendingSince = pendingExpiry - 86_400_000L
            pendingBuyIn = response.buyIn ?: wager
            pendingPlayer = opponent
            note = response.message ?: "Challenge sent to $opponent."
        }
    }

    ArcadePage(scroll) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { ArcadeTitle("RPS Duels") }
            IconActionChip(Icons.Filled.Refresh, "Refresh opponents and invites", { refresh++ }, enabled = !action.busy)
        }
        reveal?.let { DuelClash(it, round) }
        ArcadeChips {
            FilterChip(botMode, { botMode = true; inviteId = null }, { Text("Bots") }, enabled = !action.busy)
            FilterChip(!botMode, { botMode = false }, { Text("PvP") }, enabled = !action.busy)
        }
        if (botMode) {
            if (bots.isEmpty()) Text(if (botError == null) "Loading opponents…" else "Opponents unavailable", color = MutedInk)
            ArcadeChips {
                bots.forEach { bot ->
                    val selected = selectedBot == bot.name
                    HolographicFoilCard(Modifier.width(160.dp).height(80.dp), rarityColor = if (selected) NeonCyan else Outline, animateSheen = selected) {
                        Column(
                            Modifier.fillMaxSize().clickable(enabled = !action.busy, role = Role.Button) { selectedBot = bot.name }.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Text(bot.name, fontWeight = FontWeight.Black, color = if (selected) NeonCyan else Ink)
                            Text("${bot.title} · ${bot.mood}", color = MutedInk, style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
        } else if (invite == null) {
            OutlinedTextField(
                username, { username = it; inviteId = null }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text("Find player") }, enabled = !action.busy
            )
            if (found.isNotEmpty()) {
                ArcadeChips {
                    found.forEach { person ->
                        FilterChip(username.equals(person.username, ignoreCase = true), { username = person.username },
                            { Text(person.username) }, enabled = !action.busy)
                    }
                }
            }
            ArcadeError(searchError)
        }
        if (invites.isNotEmpty()) {
            Text("Invites", style = MaterialTheme.typography.labelLarge, color = MutedInk)
            ArcadeChips {
                invites.forEach { incoming ->
                    FilterChip(invite?.id == incoming.id, {
                        botMode = false
                        username = incoming.fromUsername
                        inviteId = incoming.id
                    }, label = {
                        Text("${incoming.fromUsername} · ${coins(incoming.buyIn)}",
                            style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"))
                    }, enabled = !action.busy)
                }
            }
        }
        ArcadeError(if (botMode) botError ?: inviteError else inviteError)
        if (invite != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(invite.fromUsername, Modifier.weight(1f), fontWeight = FontWeight.Black, maxLines = 1)
                ArcadePill("${coins(invite.buyIn)} coins", NeonEmerald)
                IconActionChip(Icons.Filled.Close, "Clear selected invite", { inviteId = null; username = "" }, enabled = !action.busy)
            }
        } else if (inviteId == null) ArcadeBet(bet, { bet = it }, balance, action.busy, lastBet)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DuelPick.entries.forEach { pick ->
                OutlinedButton(
                    onClick = { choose(pick) }, enabled = available, modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 9.dp)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        DuelEmblem(pick, Modifier.size(40.dp), if (available) pick.accent else MutedInk)
                        Text(pick.label, maxLines = 1)
                    }
                }
            }
        }
        note?.let { Text(it, color = NeonCyan) }
        if (note == null) pendingPlayer?.let { Text("Waiting for $it to accept.", color = NeonCyan) }
        ArcadeError(action.error)
    }
}

@Composable
private fun DuelClash(reveal: DuelReveal, round: Int) {
    val reduced = LocalReducedMotion.current
    val approach = remember(round) { Animatable(if (reduced) 0f else 1f) }
    val wave = remember(round) { Animatable(1f) }
    val playerWins = reveal.player.beats(reveal.opponent)
    val draw = reveal.player == reveal.opponent
    val accent = if (draw) NeonAmber else if (playerWins) NeonEmerald else NeonPink

    LaunchedEffect(round, reduced) {
        if (reduced) {
            approach.snapTo(0f)
        } else {
            coroutineScope {
                launch { approach.animateTo(0f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium)) }
                launch {
                    delay(135)
                    wave.snapTo(0f)
                    wave.animateTo(1f, tween(460))
                }
            }
        }
    }

    Column(
        Modifier.fillMaxWidth().clip(ArcadeShape).background(Brush.verticalGradient(listOf(PanelRaised, Panel)))
            .border(1.dp, accent.copy(alpha = .7f), ArcadeShape).padding(10.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(Modifier.fillMaxWidth().height(143.dp), contentAlignment = Alignment.Center) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ClashCard(reveal.player, "You", playerWins, round, Modifier.weight(1f).graphicsLayer {
                    translationX = -approach.value * 78.dp.toPx()
                    rotationZ = -approach.value * 14
                })
                ClashCard(reveal.opponent, reveal.name, !draw && !playerWins, round, Modifier.weight(1f).graphicsLayer {
                    translationX = approach.value * 78.dp.toPx()
                    rotationZ = approach.value * 14
                })
            }
            ImpactShockwave(wave.value, accent, Modifier.matchParentSize())
        }
        val title = when {
            draw -> "DRAW"
            playerWins && reveal.payout != null -> "+${coins(reveal.payout)} coins"
            playerWins -> "DUEL WON"
            else -> "DUEL LOST"
        }
        Text(title, color = accent, fontWeight = FontWeight.Black)
        reveal.quip?.takeIf { it.isNotBlank() }?.let {
            Text(it, Modifier.padding(top = 5.dp), color = MutedInk, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun ClashCard(pick: DuelPick, player: String, won: Boolean, round: Int, modifier: Modifier) {
    val color = if (won) NeonEmerald else pick.accent
    BamCardSlam(round, modifier, color) {
        HolographicFoilCard(Modifier.fillMaxWidth().height(115.dp), rarityColor = color, animateSheen = won) {
            Column(
                Modifier.fillMaxSize().padding(8.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center
            ) {
                Text(player, color = color, fontWeight = FontWeight.Black, maxLines = 1)
                DuelEmblem(pick, Modifier.size(49.dp), color)
                Text(pick.label, color = color, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
private fun DuelEmblem(pick: DuelPick, modifier: Modifier, color: Color) {
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val u = size.minDimension
        when (pick) {
            DuelPick.Rock -> {
                arcadePolygon(color, .12f to .72f, .22f to .37f, .50f to .14f, .77f to .30f, .93f to .66f, .74f to .86f, .27f to .89f)
                arcadePolygon(Obsidian.copy(alpha = .36f), .22f to .37f, .50f to .14f, .61f to .51f, .40f to .70f, .12f to .72f)
                arcadePolygon(Color.White.copy(alpha = .38f), .50f to .14f, .77f to .30f, .61f to .51f)
            }
            DuelPick.Paper -> {
                arcadePolygon(color, .21f to .08f, .64f to .08f, .83f to .28f, .83f to .92f, .21f to .92f)
                arcadePolygon(Obsidian.copy(alpha = .5f), .64f to .08f, .64f to .28f, .83f to .28f)
                for (line in 0..2) drawRoundRect(Obsidian, Offset(w * .32f, h * (.40f + .13f * line)),
                    Size(w * (.36f - .04f * line), h * .045f), CornerRadius(u * .02f))
            }
            DuelPick.Scissors -> {
                drawLine(color, Offset(w * .31f, h * .69f), Offset(w * .78f, h * .13f), u * .085f, StrokeCap.Round)
                drawLine(color, Offset(w * .69f, h * .69f), Offset(w * .22f, h * .13f), u * .085f, StrokeCap.Round)
                drawCircle(color, u * .137f, Offset(w * .26f, h * .77f), style = Stroke(u * .075f))
                drawCircle(color, u * .137f, Offset(w * .74f, h * .77f), style = Stroke(u * .075f))
                drawCircle(Color.White, u * .033f, Offset(w * .50f, h * .47f))
            }
        }
    }
}
