package me.elfeel.rps.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Casino
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Layers
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import me.elfeel.rps.data.Bet
import me.elfeel.rps.data.BetRequestCreate
import me.elfeel.rps.data.ParlayLeg
import me.elfeel.rps.data.ParlayRequest
import me.elfeel.rps.data.PredictionRequest
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.QuickBetBar
import me.elfeel.rps.ui.components.RollingCoinCounter
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BetsScreen(repository: RpsRepository) {
    val player by repository.userStats.collectAsStateWithLifecycle()
    val action = rememberFeatureAction()
    val loading = rememberFeatureAction()
    val requestAction = rememberFeatureAction()
    val requestDraft = rememberSaveable(saver = MarketRequestDraft.Saver) { MarketRequestDraft() }
    val sound = LocalSoundHaptics.current
    var markets by remember { mutableStateOf<List<Bet>?>(null) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var parlayWager by rememberSaveable { mutableStateOf("10") }
    var lastWager by rememberSaveable { mutableStateOf<Int?>(null) }
    var lastParlayWager by rememberSaveable { mutableStateOf<Int?>(null) }
    var selections by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var usedMarkets by remember { mutableStateOf(setOf<String>()) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val balance = player?.balance ?: 0.0
    val playerId = player?.userId

    fun loadMarkets() {
        if (action.busy) return
        loading.run {
            markets = repository.read { getActiveBets() }.sortedByDescending(Bet::isDailyGroupMarket)
            now = System.currentTimeMillis()
            if (repository.userStats.value == null) repository.refreshUserStats()
        }
    }

    LaunchedEffect(repository) { loadMarkets() }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1_000)
            now = System.currentTimeMillis()
        }
    }
    val busy = action.busy || loading.busy
    val active = markets.orEmpty().filter { it.isOpen(now) }
    val eligible = active.filter { bet ->
        bet.id !in usedMarkets && (playerId == null || bet.predictions.none { it.featureString("user") == playerId })
    }
    val legs = eligible.mapNotNull { bet ->
        val choice = selections[bet.id]
        bet.outcomes().firstOrNull { it.choice == choice }?.let { bet to it }
    }
    val totalOdds = legs.fold(1.0) { odds, (_, outcome) -> odds * outcome.odds }
    val wager = parlayWager.toIntOrNull() ?: 0
    val estimatedPayout = wager * totalOdds
    val listState = key(tab) { rememberLazyListState() }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Icon(Icons.Default.Casino, null, tint = NeonCyan)
            Text("Bets", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
            RollingCoinCounter(balance)
        }
        TabRow(selectedTabIndex = tab) {
            listOf(
                Triple("Markets", Icons.Default.Casino, "Active markets"),
                Triple("Parlay", Icons.Default.Layers, "Parlay builder"),
                Triple("Request", Icons.Default.AddCircleOutline, "Request a market")
            ).forEachIndexed { index, (label, icon, description) ->
                Tab(
                    selected = tab == index, onClick = { tab = index },
                    icon = { Icon(icon, description, Modifier.size(20.dp)) },
                    text = { Text(label, maxLines = 1, style = MaterialTheme.typography.labelMedium) }
                )
            }
        }
        Column(Modifier.padding(horizontal = 16.dp)) {
            BetsNotice(loading, showProgress = false)
            BetsNotice(action)
        }
        PullToRefreshBox(
            isRefreshing = loading.busy,
            onRefresh = ::loadMarkets,
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(
                Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp), state = listState
            ) {
                when (tab) {
                    0 -> {
                        if (markets != null && active.isEmpty()) item { Text("No markets are open.") }
                        items(active, key = { "market-${it.id}" }) { bet ->
                            var amount by rememberSaveable { mutableStateOf("10") }
                            val stake = amount.toIntOrNull() ?: 0
                            MarketBetPanel(bet) {
                                BetWager(amount, { amount = it }, balance, lastWager, busy)
                                bet.outcomes().forEach { outcome ->
                                    OutlinedButton(
                                        modifier = Modifier.fillMaxWidth(),
                                        enabled = !busy && stake > 0 && stake <= balance && bet.isOpen(now),
                                        onClick = {
                                            action.run {
                                                if (!bet.isOpen(System.currentTimeMillis())) {
                                                    action.message = "This market has closed. Pull down for the latest markets."
                                                    return@run
                                                }
                                                val result = repository.placePrediction(PredictionRequest(bet.id, outcome.choice, stake.toDouble()))
                                                lastWager = stake
                                                usedMarkets = usedMarkets + bet.id
                                                result.bet?.let { updated ->
                                                    markets = markets?.map { if (it.id == updated.id) updated else it }
                                                }
                                                sound?.chip()
                                                action.message = result.message
                                            }
                                        }
                                    ) {
                                        Text(outcome.choice, Modifier.weight(1f))
                                        Text("×${featureNumber(outcome.odds)}", color = NeonCyan, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                    1 -> {
                        item {
                            FeaturePanel(accent = NeonCyan) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Icon(Icons.Default.Layers, null, tint = NeonCyan)
                                    Text("Parlay Builder", style = MaterialTheme.typography.titleLarge)
                                }
                                Text(
                                    "${legs.size} selections · ×${featureNumber(totalOdds)}",
                                    style = MaterialTheme.typography.headlineSmall, color = NeonCyan,
                                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                                )
                                if (legs.size < 2) Text("Choose one outcome in each of at least two markets.")
                                legs.forEach { (bet, outcome) ->
                                    InputChip(
                                        selected = true, enabled = !busy,
                                        onClick = { selections = selections - bet.id },
                                        label = { Text("${bet.displayTitle()} · ${outcome.choice}") },
                                        trailingIcon = { Icon(Icons.Default.Close, "Remove selection", Modifier.size(16.dp)) }
                                    )
                                }
                                BetWager(parlayWager, { parlayWager = it }, balance, lastParlayWager, busy)
                                if (legs.size >= 2 && wager > 0 && estimatedPayout.isFinite()) {
                                    Text("Potential payout · ${featureCoins(estimatedPayout)}", color = NeonAmber)
                                }
                                Button(
                                    modifier = Modifier.fillMaxWidth(),
                                    enabled = !busy && legs.size >= 2 && totalOdds.isFinite() && estimatedPayout.isFinite() && wager > 0 && wager <= balance,
                                    onClick = {
                                        action.run {
                                            if (legs.any { (bet, _) -> !bet.isOpen(System.currentTimeMillis()) }) {
                                                markets = repository.read { getActiveBets() }.sortedByDescending(Bet::isDailyGroupMarket)
                                                action.message = "A selected market closed. Review your parlay."
                                            } else {
                                                val request = ParlayRequest(legs.map { (bet, outcome) -> ParlayLeg(bet.id, outcome.choice) }, wager.toDouble())
                                                val result = repository.placeParlay(request)
                                                lastParlayWager = wager
                                                usedMarkets = usedMarkets + request.bets.map { it.betId }
                                                selections = emptyMap()
                                                sound?.chip()
                                                action.message = "${result.message} · ×${featureNumber(result.totalOdds ?: totalOdds)}"
                                            }
                                        }
                                    }
                                ) {
                                    Icon(Icons.Default.Bolt, null, Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Place parlay")
                                }
                            }
                        }
                        if (markets != null && eligible.isEmpty()) item { Text("No eligible markets are open.") }
                        items(eligible, key = { "parlay-${it.id}" }) { bet ->
                            MarketBetPanel(bet) {
                                bet.outcomes().forEach { outcome ->
                                    val selected = selections[bet.id] == outcome.choice
                                    FilterChip(
                                        modifier = Modifier.fillMaxWidth(), selected = selected, enabled = !busy,
                                        onClick = {
                                            selections = if (selected) selections - bet.id else selections + (bet.id to outcome.choice)
                                        },
                                        label = { Text("${outcome.choice} · ×${featureNumber(outcome.odds)}") }
                                    )
                                }
                            }
                        }
                    }
                    else -> item { MarketRequestForm(repository, requestDraft, requestAction) }
                }
            }
        }
    }
}

@Composable
private fun MarketBetPanel(bet: Bet, content: @Composable ColumnScope.() -> Unit) {
    val daily = bet.isDailyGroupMarket()
    val glow = if (daily) Modifier.drawBehind {
        listOf(14f to .035f, 8f to .06f, 3f to .18f).forEach { (width, alpha) ->
            drawRoundRect(NeonAmber.copy(alpha = alpha), cornerRadius = CornerRadius(18.dp.toPx()), style = Stroke(width.dp.toPx()))
        }
    } else Modifier
    Surface(
        modifier = Modifier.fillMaxWidth().then(glow), shape = RoundedCornerShape(18.dp),
        color = if (daily) MaterialTheme.colorScheme.surfaceVariant else MaterialTheme.colorScheme.surface,
        border = BorderStroke(if (daily) 1.5.dp else 1.dp, if (daily) NeonAmber else MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (daily) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Icon(Icons.Default.Bolt, null, Modifier.size(18.dp), tint = NeonAmber)
                FeatureLabel("DAILY GROUP MARKET", NeonAmber)
            }
            Text(bet.displayTitle(), style = MaterialTheme.typography.titleLarge)
            bet.description?.takeIf(String::isNotBlank)?.let { Text(it) }
            bet.endTime?.let { Text("Closes ${featureDate(it)}", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            if (bet.outcomes().isEmpty()) Text("Odds are unavailable.")
            content()
        }
    }
}

@Composable
private fun BetWager(amount: String, onChange: (String) -> Unit, balance: Double, lastBet: Int?, disabled: Boolean) {
    OutlinedTextField(
        value = amount,
        onValueChange = { if (it.isEmpty() || (it.all(Char::isDigit) && it.toIntOrNull() != null)) onChange(it) },
        modifier = Modifier.fillMaxWidth(), enabled = !disabled, label = { Text("Wager in coins") }, singleLine = true,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number)
    )
    QuickBetBar(
        amount.toIntOrNull() ?: 0, { onChange(it.toString()) }, balance,
        min = 1, max = Int.MAX_VALUE, lastBet = lastBet, disabled = disabled
    )
}

private class MarketRequestDraft(title: String = "", market: String = "", desiredOdds: String = "", notes: String = "") {
    var title by mutableStateOf(title)
    var market by mutableStateOf(market)
    var desiredOdds by mutableStateOf(desiredOdds)
    var notes by mutableStateOf(notes)

    companion object {
        val Saver = listSaver<MarketRequestDraft, String>(
            save = { listOf(it.title, it.market, it.desiredOdds, it.notes) },
            restore = { MarketRequestDraft(it[0], it[1], it[2], it[3]) }
        )
    }
}

@Composable
private fun MarketRequestForm(repository: RpsRepository, draft: MarketRequestDraft, action: FeatureAction) {
    val sound = LocalSoundHaptics.current
    FeaturePanel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Default.AddCircleOutline, null, tint = NeonCyan)
            Text("Market Request", style = MaterialTheme.typography.titleLarge)
        }
        Text("Propose an event and how its outcome should be settled.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        BetsNotice(action)
        OutlinedTextField(draft.title, { draft.title = it.take(140) }, Modifier.fillMaxWidth(), enabled = !action.busy, label = { Text("Title") }, singleLine = true)
        OutlinedTextField(draft.market, { draft.market = it.take(300) }, Modifier.fillMaxWidth(), enabled = !action.busy, label = { Text("Market and outcomes") })
        OutlinedTextField(draft.desiredOdds, { draft.desiredOdds = it.take(40) }, Modifier.fillMaxWidth(), enabled = !action.busy, label = { Text("Suggested decimal odds") }, singleLine = true)
        OutlinedTextField(draft.notes, { draft.notes = it.take(600) }, Modifier.fillMaxWidth(), enabled = !action.busy, label = { Text("Settlement rules or notes") }, minLines = 3)
        Button(
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                action.run {
                    val created = repository.read {
                        submitBetRequest(
                            BetRequestCreate(
                                title = draft.title.trim(),
                                market = draft.market.trim(),
                                desiredOdds = draft.desiredOdds.trim(),
                                notes = draft.notes.trim()
                            )
                        )
                    }
                    sound?.chip()
                    action.message = "Submitted \"${created.title}\" for staff review."
                    draft.title = ""
                    draft.market = ""
                    draft.desiredOdds = ""
                    draft.notes = ""
                }
            },
            enabled = !action.busy && draft.title.isNotBlank()
        ) {
            Icon(Icons.AutoMirrored.Filled.Send, null, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(if (action.busy) "Submitting..." else "Submit request")
        }
    }
}

@Composable
private fun BetsNotice(action: FeatureAction, showProgress: Boolean = true) {
    if (showProgress && action.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    val notice = action.error ?: action.message
    notice?.let {
        Text(
            it.replace("Refresh to check", "Pull down to check"),
            Modifier.padding(vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite },
            color = if (action.error != null) MaterialTheme.colorScheme.error else NeonEmerald
        )
    }
}

private data class OutcomeOdds(val choice: String, val odds: Double)

private fun Bet.outcomes(): List<OutcomeOdds> = options.mapNotNull { option ->
    val choice = option.text?.takeIf(String::isNotBlank) ?: return@mapNotNull null
    val odds = option.odds?.takeIf { it.isFinite() && it >= 1 } ?: return@mapNotNull null
    OutcomeOdds(choice, odds)
}.distinctBy { it.choice }

private fun Bet.isDailyGroupMarket(): Boolean = listOf(title, description.orEmpty()).any {
    it.contains("[Auto-Daily", ignoreCase = true) || it.contains("Group Reactions", ignoreCase = true)
}

private fun Bet.displayTitle(): String = title.replace(Regex("^\\[Auto-Daily[^]]*]\\s*", RegexOption.IGNORE_CASE), "")
    .ifBlank { title }

private fun Bet.isOpen(now: Long): Boolean = featureTime(endTime) > now
