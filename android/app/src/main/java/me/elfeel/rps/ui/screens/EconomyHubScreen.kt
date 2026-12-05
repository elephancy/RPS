package me.elfeel.rps.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import me.elfeel.rps.data.*
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.HeraldicBadgeArt
import me.elfeel.rps.ui.components.FoilPackRipper
import me.elfeel.rps.ui.components.ImpactShockwave
import me.elfeel.rps.ui.theme.LocalReducedMotion
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald
import me.elfeel.rps.ui.theme.NeonPink
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.FormatStyle
import kotlin.math.floor

private val packOrder = listOf("rookie", "standard", "contender", "elite", "division", "mythic", "anomaly")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EconomyHubScreen(repository: RpsRepository) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val action = rememberFeatureAction()
    val sound = LocalSoundHaptics.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var page by remember { mutableStateOf<EconomyResponse?>(null) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var packToRip by remember { mutableStateOf<String?>(null) }
    var packResult by remember { mutableStateOf<OpenPackResponse?>(null) }
    var openingPack by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var strike by remember { mutableStateOf<RaidHit?>(null) }
    var raidAmount by rememberSaveable { mutableStateOf("100") }
    var guildName by rememberSaveable { mutableStateOf("") }
    var guildTag by rememberSaveable { mutableStateOf("") }
    var guildId by rememberSaveable { mutableStateOf("") }
    var stakeAmount by rememberSaveable { mutableStateOf("") }
    var stakeDays by rememberSaveable { mutableIntStateOf(7) }

    fun refresh() {
        if (action.busy) return
        refreshing = true
        action.run {
            try {
                val response = repository.read { getEconomy() }
                page = response.copy(raid = response.raid ?: page?.raid?.takeIf { it.defeated })
            } finally {
                refreshing = false
            }
        }
    }

    fun applyCard(card: MemberCard) {
        val current = page ?: return
        page = current.copy(cards = (current.cards.filterNot { it.cardKey == card.cardKey } + card)
            .sortedByDescending { it.power })
    }

    LaunchedEffect(repository) { refresh() }
    LaunchedEffect(repository, lifecycle, tab) {
        if (tab != 2) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(15_000)
                val snapshot = page ?: continue
                if (action.busy) continue
                val updated = try {
                    repository.read { getEconomy() }
                } catch (_: IOException) {
                    continue
                } catch (_: SerializationException) {
                    continue
                }
                if (page === snapshot && !action.busy) page = snapshot.copy(auctions = updated.auctions, stakes = updated.stakes)
            }
        }
    }

    val board = page
    val balance = stats?.balance ?: board?.balance ?: 0.0
    val listState = key(tab) { rememberLazyListState() }
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            FeatureHeading("Economy Hub", action.busy, ::refresh)
            EconomyTabs(tab, enabled = !action.busy) {
                if (it != 1) strike = null
                tab = it
            }
            FeatureNotice(action)
        }
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { if (!action.busy && packToRip == null && packResult == null) refresh() },
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
        LazyColumn(
            Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp), state = listState
        ) {
            if (board == null) return@LazyColumn
            when (tab) {
                0 -> {
                    item {
                        StockVaultHero(
                            board.meta.packs["stock-vault"], balance,
                            enabled = !action.busy,
                            onOpen = { packToRip = "stock-vault" }
                        )
                    }
                    item {
                        Text("Pack Shop", style = MaterialTheme.typography.titleLarge)
                        LazyRow(
                            contentPadding = PaddingValues(vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            items(packOrder.filter(board.meta.packs::containsKey), key = { it }) { key ->
                                val pack = board.meta.packs.getValue(key)
                                val rarity = pack.minRarity ?: "common"
                                val tint = featureRarityColor(rarity)
                                HolographicFoilCard(Modifier.width(216.dp), rarityColor = tint) {
                                    Column(
                                        Modifier.fillMaxWidth().backgroundFoil(tint).padding(14.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        HeraldicBadgeArt(rarity, key, tint, Modifier.size(72.dp).align(Alignment.CenterHorizontally))
                                        FeatureLabel("${rarity.uppercase()} FLOOR", tint)
                                        Text(pack.label, style = MaterialTheme.typography.titleMedium)
                                        Text("${pack.count} cards · ${featureCoins(pack.cost)}")
                                        Surface(color = NeonEmerald.copy(alpha = .13f), shape = RoundedCornerShape(8.dp)) {
                                            Text("${featureNumber(pack.stockDropChance * 100)}% LIVE STOCK CHANCE",
                                                Modifier.padding(6.dp), color = NeonEmerald,
                                                style = MaterialTheme.typography.labelSmall)
                                        }
                                        Text(pack.description, minLines = 3, maxLines = 3,
                                            style = MaterialTheme.typography.bodySmall, overflow = TextOverflow.Ellipsis)
                                        Button(
                                            modifier = Modifier.fillMaxWidth(),
                                            enabled = !action.busy && balance >= pack.cost,
                                            onClick = { packToRip = key }
                                        ) { Text("Choose pack") }
                                    }
                                }
                            }
                        }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Collection · ${board.cards.size}", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                            OutlinedButton(enabled = !action.busy && board.cards.any { it.quantity >= 3 }, onClick = {
                                action.run {
                                    val result = repository.mutate { craft() }
                                    result.card?.let(::applyCard)
                                    result.balance?.let { page = page?.copy(balance = it) }
                                    sound?.gemChime()
                                    action.message = result.message ?: "Crafted duplicate copies."
                                }
                            }) { Text("Craft copies") }
                        }
                        if (board.cards.isEmpty()) Text("Open a pack to start your collection.")
                    }
                    items(board.cards.chunked(2), key = { "cards-${it.first().cardKey}" }) { cards ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            cards.forEach { card ->
                                key(card.cardKey) {
                                    val copies = (card.level + 2).coerceAtMost(10)
                                    MemberFoil(card, Modifier.weight(1f)) {
                                        OutlinedButton(
                                            modifier = Modifier.fillMaxWidth(),
                                            enabled = !action.busy && card.quantity >= copies,
                                            onClick = {
                                                action.run {
                                                    val result = repository.mutate { upgradeCard(CardKeyRequest(card.cardKey)) }
                                                    result.card?.let(::applyCard)
                                                    sound?.gemChime()
                                                    action.message = result.message ?: "${card.name} upgraded."
                                                }
                                            }
                                        ) { Text("Upgrade · $copies") }
                                    }
                                }
                            }
                            if (cards.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
                1 -> {
                    item {
                        val raid = board.raid
                        val wager = raidAmount.toLongOrNull() ?: 0L
                        RaidPanel(raid, strike) {
                            if (raid?.defeated == true) {
                                val playerId = stats?.userId
                                val eligible = playerId != null && raid.contributions.any { it.user == playerId } &&
                                    playerId !in raid.claimedBy
                                Button(enabled = !action.busy && eligible, onClick = {
                                    action.run {
                                        val result = repository.mutate { claimRaid(raid.id) }
                                        page = page?.copy(raid = result.raid ?: raid, balance = result.balance ?: board.balance)
                                        action.message = result.reward?.let { "Claimed ${featureCoins(it)}." } ?: result.message
                                    }
                                }) { Text("Claim raid reward") }
                            } else {
                                FeatureIntegerField(raidAmount, { raidAmount = it }, "Strike cost in coins")
                                Button(
                                    enabled = !action.busy && wager > 0 && wager <= balance,
                                    modifier = Modifier.fillMaxWidth(),
                                    onClick = {
                                        action.run {
                                            val result = repository.mutate { attackRaid(AmountRequest(wager.toDouble())) }
                                            page = page?.copy(raid = result.raid ?: raid, balance = result.balance ?: board.balance)
                                            strike = RaidHit(result.damage)
                                        }
                                    }
                                ) { Text("STRIKE BOSS") }
                            }
                        }
                    }
                    item {
                        FeaturePanel {
                            Text("Guilds", style = MaterialTheme.typography.titleLarge)
                            val guild = board.guild
                            if (guild != null) {
                                FeatureLabel("[${guild.tag}]  ${guild.name}", NeonCyan)
                                Text("Level ${guild.level} · ${guild.members.size} members")
                                Text("Treasury · ${featureCoins(guild.treasury)}")
                                Text("Guild ID · ${guild.id}", style = MaterialTheme.typography.bodySmall)
                            } else {
                                OutlinedTextField(
                                    guildName, { guildName = it.take(32) }, Modifier.fillMaxWidth(),
                                    label = { Text("Guild name") }, singleLine = true
                                )
                                OutlinedTextField(
                                    guildTag, { guildTag = it.take(5) }, Modifier.fillMaxWidth(),
                                    label = { Text("Guild tag") }, singleLine = true
                                )
                                Button(enabled = !action.busy && guildName.isNotBlank() && guildTag.isNotBlank(), onClick = {
                                    action.run {
                                        val result = repository.mutate { createGuild(GuildRequest(guildName.trim(), guildTag.trim())) }
                                        page = page?.copy(guild = result.guild)
                                        action.message = result.message ?: "Guild created."
                                    }
                                }) { Text("Create guild") }
                                HorizontalDivider()
                                OutlinedTextField(
                                    guildId, { guildId = it.take(30) }, Modifier.fillMaxWidth(),
                                    label = { Text("Guild ID") }, singleLine = true
                                )
                                OutlinedButton(
                                    enabled = !action.busy && guildId.trim().matches(Regex("[0-9a-fA-F]{24}")),
                                    onClick = {
                                        action.run {
                                            val result = repository.mutate { joinGuild(guildId.trim()) }
                                            page = page?.copy(guild = result.guild)
                                            action.message = result.message ?: "Joined guild."
                                        }
                                    }
                                ) { Text("Join guild") }
                            }
                        }
                    }
                }
                else -> {
                    val auctions = board.auctions.filter { it.active && !it.settled }
                    item {
                        Text("Active Auctions", style = MaterialTheme.typography.titleLarge)
                        if (auctions.isEmpty()) Text("No auctions are open.")
                    }
                    items(auctions, key = { "auction-${it.id}" }) { auction ->
                        val nextBid = maxOf(auction.startingBid, floor(auction.currentBid) + 1)
                        FeaturePanel {
                            Text(auction.title, style = MaterialTheme.typography.titleMedium)
                            if (auction.description.isNotBlank()) Text(auction.description)
                            Text(if (auction.currentBid > 0) "Current bid · ${featureCoins(auction.currentBid)}"
                                else "Opening bid · ${featureCoins(auction.startingBid)}", color = NeonAmber)
                            Text("Closes ${featureDate(auction.endsAt)}")
                            Button(
                                enabled = !action.busy && nextBid <= balance && featureTime(auction.endsAt) > System.currentTimeMillis(),
                                onClick = {
                                    action.run {
                                        val result = repository.mutate { bidAuction(auction.id, AmountRequest(nextBid)) }
                                        val updated = result.auction
                                        page = page?.copy(
                                            balance = result.balance ?: board.balance,
                                            auctions = board.auctions.map { if (it.id == auction.id && updated != null) updated else it }
                                        )
                                        sound?.chip()
                                        action.message = result.message ?: "Bid placed."
                                    }
                                }
                            ) { Text("Bid ${featureCoins(nextBid)}") }
                        }
                    }
                    item {
                        FeaturePanel(accent = NeonEmerald) {
                            val amount = stakeAmount.toLongOrNull() ?: 0L
                            Text("Coin Staking", style = MaterialTheme.typography.titleLarge)
                            FeatureIntegerField(stakeAmount, { stakeAmount = it }, "Coins to stake")
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf(7, 14, 30).forEach { days ->
                                    FilterChip(stakeDays == days, { stakeDays = days }, label = { Text("$days days") })
                                }
                            }
                            Text("${if (stakeDays >= 14) 22 else 14}% APR")
                            Button(enabled = !action.busy && amount > 0 && amount <= balance, onClick = {
                                val days = stakeDays
                                action.run {
                                    val result = repository.mutate { createStake(StakeRequest(amount.toDouble(), days)) }
                                    page = page?.copy(
                                        stakes = board.stakes + listOfNotNull(result.stake),
                                        balance = result.balance ?: board.balance
                                    )
                                    stakeAmount = ""
                                    action.message = result.message ?: "Stake created."
                                }
                            }) { Text("Stake coins") }
                        }
                    }
                    val stakes = board.stakes.filter { it.status == "active" && it.claimedAt == null }
                    if (stakes.isEmpty()) item { Text("No active stakes.") }
                    items(stakes, key = { "stake-${it.id}" }) { stake ->
                        FeaturePanel {
                            Text(featureCoins(stake.amount), style = MaterialTheme.typography.titleMedium)
                            Text("${featureNumber(stake.apr * 100)}% APR · Unlocks ${featureDate(stake.lockedUntil)}")
                            OutlinedButton(
                                enabled = !action.busy && featureTime(stake.lockedUntil) in 1..System.currentTimeMillis(),
                                onClick = {
                                    action.run {
                                        val result = repository.mutate { claimStake(stake.id) }
                                        page = page?.copy(
                                            stakes = board.stakes.filterNot { it.id == stake.id },
                                            balance = result.balance ?: board.balance
                                        )
                                        sound?.coinCascade()
                                        action.message = result.reward?.let { "Stake claimed · ${featureCoins(it)} interest." }
                                            ?: "Stake claimed."
                                    }
                                }
                            ) { Text("Claim stake") }
                        }
                    }
                }
            }
        }
        }
    }

    packToRip?.let { packKey ->
        val pack = page?.meta?.packs?.get(packKey)
        if (pack != null) {
            PackRipDialog(pack, openingPack, onDismiss = { if (!openingPack) packToRip = null }) {
                if (!openingPack && !action.busy) {
                    // Latch before dispatch: drag and accessibility/tap can never debit twice.
                    openingPack = true
                    action.run {
                        try {
                            val result = repository.mutate { openCardPack(OpenPackRequest(packKey)) }
                            page = page?.copy(balance = result.balance)
                            result.pulls.forEach(::applyCard)
                            packResult = result
                            sound?.winFanfare()
                        } finally {
                            openingPack = false
                            packToRip = null
                        }
                    }
                }
            }
        }
    }
    packResult?.let { result ->
        PackLootReveal(result) { packResult = null }
    }
}

@Composable
private fun EconomyTabs(selected: Int, enabled: Boolean, onSelect: (Int) -> Unit) {
    val labels = listOf("Packs & Cards", "Raids & Guilds", "Auctions & Staking")
    val icons = listOf(Icons.Default.AutoAwesome, Icons.Default.Groups, Icons.Default.Gavel)
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        labels.forEachIndexed { index, label ->
            val active = selected == index
            Surface(
                modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp),
                color = if (active) NeonPink.copy(alpha = .15f) else MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, if (active) NeonPink else MaterialTheme.colorScheme.outlineVariant)
            ) {
                Column(
                    Modifier.semantics { this.selected = active }
                        .clickable(enabled = enabled, role = Role.Tab) { onSelect(index) }
                        .padding(horizontal = 3.dp, vertical = 9.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(icons[index], null, Modifier.size(20.dp), tint = if (active) NeonPink else MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(label, style = MaterialTheme.typography.labelSmall, maxLines = 2,
                        color = if (active) NeonPink else MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
}

@Composable
private fun StockVaultHero(pack: CardPack?, balance: Double, enabled: Boolean, onOpen: () -> Unit) {
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonAmber, cornerRadius = 24.dp) {
        Box(Modifier.fillMaxWidth().background(
            Brush.linearGradient(listOf(NeonAmber.copy(alpha = .20f), NeonPink.copy(alpha = .21f), Color(0xFF131020)))
        )) {
            Canvas(Modifier.matchParentSize()) {
                val radius = size.maxDimension * .75f
                drawCircle(Brush.radialGradient(listOf(NeonAmber.copy(alpha = .23f), Color.Transparent),
                    center = Offset(size.width * .9f, size.height * .3f), radius = radius),
                    radius, Offset(size.width * .9f, size.height * .3f))
            }
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text("Member Stock Vault", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
                        Text("3 GUARANTEED LIVE STOCKS", color = NeonAmber, style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold)
                        Text("Higher share drops · Rare cards & coin jackpots",
                            style = MaterialTheme.typography.bodySmall)
                    }
                    HeraldicBadgeArt("S", "member-stock-vault", NeonAmber, Modifier.size(88.dp))
                }
                Button(
                    onClick = onOpen, modifier = Modifier.fillMaxWidth(),
                    enabled = enabled && pack != null && balance >= pack.cost,
                    colors = ButtonDefaults.buttonColors(containerColor = NeonAmber, contentColor = Color(0xFF201322))
                ) {
                    Icon(Icons.Default.AccountBalance, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Unlock · ${featureCoins(pack?.cost ?: 35_000)}", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun PackRipDialog(pack: CardPack, opening: Boolean, onDismiss: () -> Unit, onRip: () -> Unit) {
    Dialog(onDismissRequest = { if (!opening) onDismiss() }) {
        Surface(shape = RoundedCornerShape(24.dp)) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(pack.label, style = MaterialTheme.typography.titleLarge)
                Text(featureCoins(pack.cost), color = NeonAmber)
                Text(if (opening) "Opening pack…" else "Swipe the seal or tap to rip.",
                    style = MaterialTheme.typography.bodyMedium)
                FoilPackRipper(
                    onRipped = onRip, enabled = !opening,
                    modifier = Modifier.fillMaxWidth(.78f).clearAndSetSemantics {
                        contentDescription = "${pack.label}, ${featureCoins(pack.cost)}. Tap to open pack."
                        role = Role.Button
                        if (!opening) onClick("Rip ${pack.label}") { onRip(); true }
                    }
                )
                if (opening) LinearProgressIndicator(Modifier.fillMaxWidth())
                else TextButton(onClick = onDismiss) { Text("Cancel") }
            }
        }
    }
}

@Composable
private fun PackLootReveal(result: OpenPackResponse, onDismiss: () -> Unit) {
    var index by remember(result) { mutableIntStateOf(0) }
    var revealAll by remember(result) { mutableStateOf(false) }
    val sound = LocalSoundHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val wave = remember(result) { Animatable(1f) }
    val bonusCount = if (result.bonusCoins > 0) 1 else 0
    val count = result.stockDrops.size + result.pulls.size + bonusCount
    LaunchedEffect(result, reducedMotion) {
        if (!reducedMotion) {
            wave.snapTo(0f)
            wave.animateTo(1f, tween(500))
        }
    }
    fun next() {
        if (index + 1 < count) {
            index++
            sound?.gemChime()
        } else onDismiss()
    }
    @Composable
    fun loot(position: Int) {
        when {
            position < result.stockDrops.size -> StockDropFoil(result.stockDrops[position])
            position < result.stockDrops.size + result.pulls.size ->
                MemberFoil(result.pulls[position - result.stockDrops.size], Modifier.fillMaxWidth())
            else -> HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonAmber) {
                Column(Modifier.fillMaxWidth().backgroundFoil(NeonAmber).padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    HeraldicBadgeArt("Jackpot", "bonus-coins", NeonAmber, Modifier.size(100.dp))
                    Text("BONUS COIN JACKPOT", color = NeonAmber, style = MaterialTheme.typography.labelLarge)
                    Text("+${featureCoins(result.bonusCoins)}", style = MaterialTheme.typography.headlineSmall)
                    Text("Credited to your balance", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(24.dp)) {
            Box {
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Text(if (result.pack == "stock-vault") "Vault unlocked" else "Pack opened",
                        style = MaterialTheme.typography.titleLarge)
                    Text("${result.stockDrops.size} stocks · ${result.pulls.size} cards" +
                        if (result.bonusCoins > 0) " · coin jackpot" else "",
                        style = MaterialTheme.typography.bodySmall, color = NeonAmber)
                    if (count == 0) Text("Pack settled. Your balance is up to date.")
                    else if (revealAll) {
                        repeat(count) { position -> key(position) { loot(position) } }
                    } else {
                        Text("${index + 1} / $count · Tap the card to continue",
                            style = MaterialTheme.typography.labelMedium)
                        BamCardSlam(trigger = index, impactColor = if (index < result.stockDrops.size) NeonAmber else NeonCyan,
                            modifier = Modifier.fillMaxWidth()) {
                            Box(Modifier.fillMaxWidth().clickable(onClick = ::next)) {
                                key(index) { loot(index) }
                            }
                        }
                    }
                    if (revealAll || count == 0) Button(onClick = onDismiss, modifier = Modifier.fillMaxWidth()) { Text("Done") }
                    else {
                        Button(onClick = ::next, modifier = Modifier.fillMaxWidth()) {
                            Text(if (index + 1 < count) "Reveal next" else "Done")
                        }
                        if (index + 1 < count) TextButton(onClick = { revealAll = true; sound?.coinCascade() }) {
                            Text("Reveal All")
                        }
                    }
                }
                ImpactShockwave(wave.value, NeonAmber, Modifier.matchParentSize())
            }
        }
    }
}

@Composable
private fun StockDropFoil(stock: StockDrop) {
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonAmber) {
        Column(
            Modifier.fillMaxWidth().background(Brush.linearGradient(
                listOf(NeonAmber.copy(alpha = .19f), NeonEmerald.copy(alpha = .16f), Color.Transparent)))
                .padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            FeatureLabel("LIVE MEMBER STOCK · TIER ${stock.tier}", NeonAmber)
            HeraldicBadgeArt(stock.tier, stock.memberSlug, NeonAmber, Modifier.size(144.dp))
            Text(stock.name, style = MaterialTheme.typography.titleLarge)
            Text(stock.symbol, color = NeonEmerald, style = MaterialTheme.typography.titleMedium)
            Text("+${stock.shares} shares in your portfolio", color = NeonAmber, style = MaterialTheme.typography.titleMedium)
            Text("Live value · ${featureCoins(stock.totalValue)}", color = NeonEmerald)
            Text("${featureCoins(stock.currentPrice)} / share at opening", style = MaterialTheme.typography.bodySmall)
        }
    }
}

private class RaidHit(val damage: Double?)

@Composable
private fun RaidPanel(raid: BossRaid?, strike: RaidHit?, controls: @Composable ColumnScope.() -> Unit) {
    val reducedMotion = LocalReducedMotion.current
    val ratio = if (raid != null && raid.maxHp > 0) (raid.hp / raid.maxHp).toFloat().coerceIn(0f, 1f) else 0f
    val health by animateFloatAsState(ratio, tween(if (reducedMotion) 0 else 420), label = "Boss HP")
    val pulse = remember { Animatable(1f) }
    LaunchedEffect(strike, reducedMotion) {
        if (strike != null && !reducedMotion) {
            pulse.snapTo(0f)
            pulse.animateTo(1f, tween(430))
        }
    }
    BamCardSlam(trigger = strike, modifier = Modifier.fillMaxWidth(), impactColor = NeonPink) {
        FeaturePanel(accent = NeonPink) {
            FeatureLabel("BOSS RAID", NeonPink)
            Text(raid?.name ?: "Summon the next boss", style = MaterialTheme.typography.titleLarge)
            if (raid != null) {
                LinearProgressIndicator(
                    progress = { health }, modifier = Modifier.fillMaxWidth().height(8.dp),
                    color = NeonPink
                )
                Text("${featureNumber(raid.hp)} / ${featureNumber(raid.maxHp)} HP")
                Text("Reward pool · ${featureCoins(raid.rewardPool)}")
            }
            strike?.damage?.let { Text("−${featureNumber(it)} HP", color = NeonAmber) }
            controls()
        }
        ImpactShockwave(pulse.value, NeonPink, Modifier.matchParentSize())
    }
}

@Composable
private fun MemberFoil(card: MemberCard, modifier: Modifier = Modifier, controls: @Composable () -> Unit = {}) {
    val tint = featureRarityColor(card.rarity)
    HolographicFoilCard(modifier, tint) {
        Column(
            Modifier.fillMaxWidth().backgroundFoil(tint).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp)
        ) {
            FeatureLabel("TIER ${card.tier.uppercase()}", tint)
            HeraldicBadgeArt(card.tier, card.styleSeed.ifBlank { card.cardKey }, tint,
                Modifier.size(96.dp).align(Alignment.CenterHorizontally))
            Text(card.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(card.rarity.uppercase(), style = MaterialTheme.typography.labelSmall, color = tint)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                FoilStat("LVL", featureNumber(card.level), Modifier.weight(1f))
                FoilStat("PWR", featureNumber(card.power), Modifier.weight(1f))
                FoilStat("COPY", featureNumber(card.quantity), Modifier.weight(1f))
            }
            controls()
        }
    }
}

@Composable
private fun FoilStat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
        Text(value, style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
internal fun FeatureInsignia(mark: String, tint: Color) {
    Box(Modifier.fillMaxWidth().height(84.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val radius = size.minDimension * 0.43f
            drawCircle(tint.copy(alpha = 0.1f), radius)
            drawCircle(tint.copy(alpha = 0.56f), radius, style = Stroke(1.dp.toPx()))
            val seal = Path().apply {
                moveTo(center.x, center.y - radius * 1.15f)
                lineTo(center.x + radius * 1.25f, center.y)
                lineTo(center.x, center.y + radius * 1.15f)
                lineTo(center.x - radius * 1.25f, center.y)
                close()
            }
            drawPath(seal, tint.copy(alpha = 0.32f), style = Stroke(1.dp.toPx()))
            drawLine(tint.copy(alpha = 0.28f), Offset(0f, center.y), Offset(center.x - radius * 1.25f, center.y))
            drawLine(tint.copy(alpha = 0.28f), Offset(center.x + radius * 1.25f, center.y), Offset(size.width, center.y))
        }
        Text(mark, style = MaterialTheme.typography.headlineSmall, color = tint)
    }
}

@Composable
internal fun FeatureReveal(
    title: String, count: Int, onDismiss: () -> Unit, color: (Int) -> Color,
    card: @Composable (Int) -> Unit
) {
    if (count < 1) return
    var index by remember { mutableIntStateOf(0) }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.surface) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(title, style = MaterialTheme.typography.titleLarge)
                if (count > 1) Text("Card ${index + 1} of $count", color = MaterialTheme.colorScheme.onSurfaceVariant)
                BamCardSlam(trigger = index, impactColor = color(index), modifier = Modifier.fillMaxWidth()) {
                    key(index) { card(index) }
                }
                Button(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { if (index + 1 < count) index++ else onDismiss() }
                ) { Text(if (index + 1 < count) "Reveal next" else "Done") }
            }
        }
    }
}

internal fun featureRarityColor(rarity: String?): Color = when (rarity?.lowercase()) {
    "uncommon" -> NeonEmerald
    "rare" -> NeonCyan
    "epic" -> Color(0xFFBBA3FF)
    "legendary" -> NeonAmber
    "mythic", "mythical" -> NeonPink
    "anomaly" -> Color(0xFFFF9B84)
    else -> Color(0xFFC6D2E5)
}

internal fun featureTime(timestamp: String?): Long = try {
    timestamp?.let { Instant.parse(it).toEpochMilli() } ?: 0L
} catch (_: DateTimeParseException) {
    0L
}

internal fun featureDate(timestamp: String): String {
    val time = featureTime(timestamp)
    return if (time == 0L) timestamp else DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
        .withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(time))
}

internal fun JsonObject.featureString(key: String): String? =
    (get(key) as? JsonPrimitive)?.contentOrNull

internal fun Modifier.backgroundFoil(tint: Color): Modifier =
    background(Brush.verticalGradient(listOf(tint.copy(alpha = 0.19f), Color.Transparent)))
