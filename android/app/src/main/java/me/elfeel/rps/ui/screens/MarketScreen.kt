package me.elfeel.rps.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.SerializationException
import me.elfeel.rps.RpsRoute
import me.elfeel.rps.data.MarketAsset
import me.elfeel.rps.data.MarketResponse
import me.elfeel.rps.data.MarketTradeRequest
import me.elfeel.rps.data.MarketTradeResponse
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.audio.SoundHaptics
import me.elfeel.rps.ui.components.HeraldicBadgeArt
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.components.RollingCoinCounter
import me.elfeel.rps.ui.theme.NeonAmber
import me.elfeel.rps.ui.theme.NeonCyan
import me.elfeel.rps.ui.theme.NeonEmerald
import me.elfeel.rps.ui.theme.NeonPink
import java.io.IOException
import java.text.NumberFormat
import kotlin.math.floor

private val marketCategories = linkedMapOf(
    "rps-member" to "Member Stocks", "all" to "All", "stock" to "Stocks",
    "crypto" to "Crypto", "option" to "Options"
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarketScreen(repository: RpsRepository, onNavigate: (String) -> Unit) {
    val player by repository.userStats.collectAsStateWithLifecycle()
    val sound = LocalSoundHaptics.current
    val action = rememberFeatureAction()
    var market by remember { mutableStateOf<MarketResponse?>(null) }
    var category by rememberSaveable { mutableStateOf("rps-member") }
    var search by rememberSaveable { mutableStateOf("") }
    var portfolioOpen by rememberSaveable { mutableStateOf(false) }
    var tradeSymbol by rememberSaveable { mutableStateOf<String?>(null) }
    var selling by rememberSaveable { mutableStateOf(false) }
    var quantity by rememberSaveable { mutableLongStateOf(1L) }
    var confirmPrestige by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var refreshVersion by remember { mutableIntStateOf(0) }
    var loadError by remember { mutableStateOf<String?>(null) }

    fun refresh() { if (!action.busy && !refreshing) refreshVersion++ }
    fun applyTrade(result: MarketTradeResponse) {
        market = market?.copy(
            portfolio = result.portfolio, portfolioValue = result.portfolioValue, balance = result.balance,
            canPrestige = result.balance >= (market?.nextThreshold ?: Double.POSITIVE_INFINITY)
        )
    }
    fun submitOrder(symbol: String, units: Double, isSale: Boolean, sellAll: Boolean = false, onSuccess: () -> Unit = {}) {
        action.run {
            val request = MarketTradeRequest(symbol, units, sellAll = sellAll)
            val result = repository.mutate { if (isSale) sellAsset(request) else buyAsset(request) }
            applyTrade(result)
            onSuccess()
            sound?.chip()
            action.message = "${if (isSale) "Sold" else "Bought"} ${marketShares(units)} $symbol."
        }
    }

    LaunchedEffect(repository, category, refreshVersion) {
        refreshing = true
        loadError = null
        try {
            market = repository.read { getMarket(category = category) }
        } catch (failure: RpsApiException) {
            loadError = failure.message
        } catch (_: IOException) {
            loadError = "Connection interrupted. Pull down to try again."
        } catch (_: SerializationException) {
            loadError = "The server returned an unexpected response. Pull down to try again."
        } finally {
            refreshing = false
        }
    }
    LaunchedEffect(repository, refreshVersion) {
        if (repository.userStats.value == null || refreshVersion > 0) {
            screenRequest { repository.refreshUserStats() }
        }
    }
    val board = market
    val balance = player?.balance
    val assetsBySymbol = remember(board?.assets) { board?.assets.orEmpty().associateBy { it.symbol } }
    val positionsBySymbol = remember(board?.portfolio) { board?.portfolio.orEmpty().associateBy { it.symbol } }
    val busy = action.busy || refreshing
    val assets = remember(board?.assets, category, search) {
        val query = search.trim()
        board?.assets.orEmpty().filter {
            (category == "all" || it.category == category) &&
                (it.symbol.contains(query, true) || it.name.contains(query, true))
        }.sortedBy { it.category != "rps-member" }
    }

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Market", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall)
                balance?.let { RollingCoinCounter(it) }
                if (loadError != null) {
                    IconActionChip(Icons.Filled.Refresh, "Reload market", ::refresh, enabled = !busy)
                }
            }
            FeatureNotice(action)
            loadError?.let { error ->
                Text(error, color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
        }
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = ::refresh,
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (board == null) return@LazyColumn
                item {
                    FeaturePanel(accent = NeonCyan) {
                        FeatureLabel("PORTFOLIO VALUE", NeonCyan)
                        Text(featureCoins(board.portfolioValue), style = MaterialTheme.typography.headlineMedium)
                        Text("Prestige ${board.prestigeLevel}", style = MaterialTheme.typography.labelMedium)
                        Button(
                            modifier = Modifier.fillMaxWidth(),
                            enabled = !busy && board.portfolio.isNotEmpty(),
                            onClick = {
                                action.run {
                                    val result = repository.mutate { claimDividends() }
                                    applyTrade(result)
                                    val dividend = result.dividendTotal ?: result.payout ?: 0.0
                                    if (dividend > 0) sound?.coinCascade()
                                    action.message = if (dividend > 0) "Claimed ${featureCoins(dividend)}."
                                    else "No dividends are ready to claim."
                                }
                            }
                        ) { Text("Claim 24h Dividends") }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { onNavigate(RpsRoute.ECONOMY) }, enabled = !busy) {
                                Text("Economy Hub")
                            }
                            if (balance != null && balance >= board.nextThreshold) {
                                OutlinedButton(onClick = { confirmPrestige = true }, enabled = !busy) {
                                    Text("Prestige")
                                }
                            }
                        }
                    }
                }
                item {
                    OutlinedButton(
                        modifier = Modifier.fillMaxWidth(), onClick = { portfolioOpen = !portfolioOpen }
                    ) {
                        Text("My Portfolio · ${board.portfolio.size} holdings · ${if (portfolioOpen) "Hide" else "Show"}")
                    }
                }
                if (portfolioOpen) {
                    if (board.portfolio.isEmpty()) item { Text("Your portfolio is empty.") }
                    items(board.portfolio, key = { "holding-${it.symbol}" }) { position ->
                        val asset = assetsBySymbol[position.symbol]
                        val price = position.currentPrice ?: asset?.currentPrice ?: position.avgPrice
                        val value = position.currentValue ?: price * position.quantity
                        val gain = position.gainLoss ?: (value - position.avgPrice * position.quantity)
                        FeaturePanel {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(position.name ?: position.symbol, style = MaterialTheme.typography.titleMedium)
                                    Text("${marketShares(position.quantity)} shares · ${featureCoins(value)}")
                                    Text("${if (gain >= 0) "+" else "−"}${featureCoins(kotlin.math.abs(gain))}",
                                        color = if (gain >= 0) NeonEmerald else NeonPink)
                                }
                                OutlinedButton(
                                    enabled = position.quantity > 0 && !busy,
                                    onClick = {
                                        tradeSymbol = position.symbol
                                        selling = true
                                        quantity = 1L
                                    }
                                ) { Text("Sell") }
                            }
                        }
                    }
                }
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(marketCategories.keys.toList(), key = { it }) { key ->
                            FilterChip(category == key, { category = key }, enabled = !action.busy,
                                label = { Text(marketCategories.getValue(key)) })
                        }
                    }
                    OutlinedTextField(
                        value = search, onValueChange = { search = it }, label = { Text("Search name or ticker") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                }
                if (assets.isEmpty() && !refreshing && loadError == null) item { Text("No assets match your filters.") }
                items(assets, key = { it.symbol }) { asset ->
                    MarketAssetCard(asset) {
                        if (!busy) {
                            tradeSymbol = asset.symbol
                            selling = false
                            quantity = 1L
                        }
                    }
                }
            }
        }
    }

    val position = positionsBySymbol[tradeSymbol]
    val asset = assetsBySymbol[tradeSymbol] ?: position?.let {
        MarketAsset(
            symbol = it.symbol, name = it.name ?: it.symbol, category = it.category.orEmpty(),
            currentPrice = it.currentPrice ?: it.avgPrice, basePrice = it.avgPrice,
            risk = it.risk ?: 0.5, dividendYield = it.dividendYield ?: 0.0
        )
    }
    if (board != null && asset != null) {
        val owned = position?.quantity ?: 0.0
        val maxBuy = if (balance != null && asset.currentPrice > 0) floor(balance / asset.currentPrice).toLong() else 0L
        val max = (if (selling) floor(owned).toLong() else maxBuy).coerceIn(0L, 10_000L)
        val orderQuantity = quantity.coerceIn(1L, max.coerceAtLeast(1L))
        ModalBottomSheet(onDismissRequest = { if (!action.busy) tradeSymbol = null }) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text("${asset.symbol} · ${asset.name}", style = MaterialTheme.typography.titleLarge)
                Text("${featureCoins(asset.currentPrice)} per share · ${marketShares(owned)} owned")
                FeatureTabs(listOf("Buy", "Sell"), if (selling) 1 else 0, enabled = !action.busy) {
                    selling = it == 1
                    quantity = 1L
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedButton(enabled = !busy && orderQuantity > 1, onClick = { quantity = orderQuantity - 1 }) { Text("−") }
                    Text(featureNumber(orderQuantity), modifier = Modifier.weight(1f))
                    OutlinedButton(enabled = !busy && orderQuantity < max, onClick = { quantity = orderQuantity + 1 }) { Text("+") }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("1" to 1L, "5" to 5L, "10" to 10L, "Max" to max).forEach { (label, preset) ->
                        FilterChip(
                            selected = orderQuantity == preset && label != "Max",
                            enabled = !busy && preset in 1L..max,
                            onClick = { quantity = preset; sound?.wheelTick() },
                            label = { Text(label) }
                        )
                    }
                }
                Text(
                    "${if (selling) "Estimated proceeds" else "Estimated total"} · ${featureCoins(orderQuantity * asset.currentPrice)}",
                    style = MaterialTheme.typography.titleMedium
                )
                FeatureNotice(action)
                Button(
                    modifier = Modifier.fillMaxWidth(), enabled = !busy && max >= 1,
                    onClick = { submitOrder(asset.symbol, orderQuantity.toDouble(), selling) { tradeSymbol = null } }
                ) { Text(if (selling) "Sell ${asset.symbol}" else "Buy ${asset.symbol}") }
                if (selling) {
                    OutlinedButton(
                        modifier = Modifier.fillMaxWidth(), enabled = !busy && owned > 0,
                        onClick = {
                            submitOrder(asset.symbol, owned, isSale = true, sellAll = true) { tradeSymbol = null }
                        }
                    ) { Text("Sell all · ${marketShares(owned)} shares") }
                }
            }
        }
    }

    if (confirmPrestige && board != null) {
        AlertDialog(
            onDismissRequest = { if (!action.busy) confirmPrestige = false },
            title = { Text("Prestige to level ${board.prestigeLevel + 1}?") },
            text = { Text("Your coins and holdings will reset. Your dividend multiplier will increase to ×${featureNumber(board.nextMultiplier)}.") },
            dismissButton = { TextButton(enabled = !action.busy, onClick = { confirmPrestige = false }) { Text("Cancel") } },
            confirmButton = {
                Button(enabled = !action.busy, onClick = {
                    confirmPrestige = false
                    action.run {
                        val result = repository.mutate { prestige() }
                        market = board.copy(
                            portfolio = emptyList(), portfolioValue = 0.0, balance = result.balance,
                            prestigeLevel = result.prestigeLevel, prestigeMultiplier = result.prestigeMultiplier,
                            threshold = result.nextThreshold, nextThreshold = result.nextThreshold,
                            nextMultiplier = result.nextMultiplier, canPrestige = result.balance >= result.nextThreshold
                        )
                        sound?.winFanfare()
                        action.message = result.message
                    }
                }) { Text("Prestige") }
            }
        )
    }
}

private fun marketShares(value: Double): String {
    val formatter = NumberFormat.getNumberInstance().apply { maximumFractionDigits = 8 }
    val formatted = formatter.format(value)
    return if (value != 0.0 && formatted == formatter.format(0)) value.toString() else formatted
}

@Composable
private fun MarketAssetCard(asset: MarketAsset, onClick: () -> Unit) {
    val prices = remember(asset.sparkline, asset.priceHistory) {
        asset.sparkline.ifEmpty { asset.priceHistory.map { it.price } }.filter(Double::isFinite)
    }
    val start = prices.firstOrNull()?.takeIf { it > 0 }
    val change = if (start != null && prices.size > 1) (asset.currentPrice / start - 1) * 100
        else asset.externalChange24h
    val tint = when {
        change == null -> NeonCyan
        change >= 0 -> NeonEmerald
        else -> NeonPink
    }
    FeaturePanel(modifier = Modifier.clickable(onClick = onClick)) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (asset.category == "rps-member") {
                HeraldicBadgeArt(asset.tier, asset.memberSlug, NeonCyan, Modifier.size(48.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(asset.symbol, style = MaterialTheme.typography.titleLarge)
                Text(asset.name, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (asset.category == "rps-member" && asset.tier.isNotBlank()) {
                    FeatureLabel("${asset.tier} TIER", NeonCyan)
                }
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(featureCoins(asset.currentPrice), style = MaterialTheme.typography.titleMedium)
                FeatureLabel(change?.let { "${if (it >= 0) "+" else ""}${featureNumber(it)}%" } ?: "No change data", tint)
            }
        }
        PriceSparkline(prices, tint)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            val risk = when {
                asset.risk < 0.35 -> "LOW RISK"
                asset.risk < 0.65 -> "MEDIUM RISK"
                else -> "HIGH RISK"
            }
            FeatureLabel(risk, if (asset.risk >= 0.65) NeonPink else NeonAmber)
            Text("${featureNumber(asset.dividendYield * 100)}% yield")
        }
    }
}

@Composable
private fun PriceSparkline(prices: List<Double>, tint: Color) {
    if (prices.size < 2) {
        Text("Price history unavailable", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    Spacer(
        Modifier.fillMaxWidth().height(54.dp).semantics {
            contentDescription = "Price history from ${featureCoins(prices.first())} to ${featureCoins(prices.last())}"
        }.drawWithCache {
            val low = prices.min()
            val range = prices.max() - low
            val inset = 3.dp.toPx()
            val chartHeight = size.height - 2 * inset
            val points = prices.mapIndexed { index, price ->
                val fraction = if (range == 0.0) 0.5f else ((price - low) / range).toFloat()
                Offset(inset + (size.width - 2 * inset) * index / prices.lastIndex,
                    inset + chartHeight * (1 - fraction))
            }
            val line = Path().apply {
                moveTo(points.first().x, points.first().y)
                points.zipWithNext { previous, next ->
                    val midpoint = (previous.x + next.x) / 2
                    cubicTo(midpoint, previous.y, midpoint, next.y, next.x, next.y)
                }
            }
            val fill = Path().apply {
                addPath(line)
                lineTo(size.width - inset, size.height)
                lineTo(inset, size.height)
                close()
            }
            val gradient = Brush.verticalGradient(listOf(tint.copy(alpha = 0.26f), Color.Transparent))
            val stroke = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
            onDrawBehind {
                drawLine(tint.copy(alpha = 0.16f), Offset(0f, size.height / 2), Offset(size.width, size.height / 2))
                drawPath(fill, gradient)
                drawPath(line, tint, style = stroke)
            }
        }
    )
}

internal class FeatureAction(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)
    var error by mutableStateOf<String?>(null)
        private set

    fun run(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        message = null
        scope.launch {
            try {
                block()
            } catch (failure: RpsApiException) {
                error = failure.message
            } catch (_: IOException) {
                error = "Connection interrupted. Refresh to check the latest state."
            } catch (_: SerializationException) {
                error = "The server returned an unexpected response. Refresh to check the latest state."
            } finally {
                busy = false
            }
        }
    }
}

@Composable
internal fun rememberFeatureAction(): FeatureAction {
    val scope = rememberCoroutineScope()
    return remember(scope) { FeatureAction(scope) }
}

@Composable
internal fun FeatureNotice(action: FeatureAction) {
    if (action.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    val notice = action.error ?: action.message
    if (notice != null) {
        Text(
            notice,
            modifier = Modifier.padding(vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite },
            color = if (action.error != null) MaterialTheme.colorScheme.error else NeonEmerald
        )
    }
}

@Composable
internal fun FeatureHeading(title: String, busy: Boolean, refresh: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall)
        IconActionChip(Icons.Filled.Refresh, "Reload $title", refresh, enabled = !busy)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FeatureTabs(labels: List<String>, selected: Int, enabled: Boolean = true, onSelect: (Int) -> Unit) {
    ScrollableTabRow(selectedTabIndex = selected, edgePadding = 0.dp) {
        labels.forEachIndexed { index, label ->
            Tab(
                selected = selected == index, enabled = enabled, onClick = { onSelect(index) },
                text = { Text(label, maxLines = 1) }
            )
        }
    }
}

@Composable
internal fun FeaturePanel(
    modifier: Modifier = Modifier,
    accent: Color = MaterialTheme.colorScheme.outlineVariant,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, accent.copy(alpha = 0.6f))
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
internal fun FeatureLabel(text: String, tint: Color) {
    Surface(shape = RoundedCornerShape(8.dp), color = tint.copy(alpha = 0.12f), contentColor = tint) {
        Text(text, Modifier.padding(horizontal = 8.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
internal fun FeatureIntegerField(
    value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier
) {
    OutlinedTextField(
        value, { next -> if (next.length <= 15 && next.all { it in '0'..'9' }) onChange(next) },
        modifier = modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
    )
}

internal fun featureNumber(value: Number): String = NumberFormat.getNumberInstance().apply {
    maximumFractionDigits = 2
}.format(value)

internal fun featureCoins(value: Number): String = "${featureNumber(value)} coins"

// Map feature feedback to the synthesized cues available in the shared audio engine.
internal fun SoundHaptics.chip() = wheelTick()
internal fun SoundHaptics.winFanfare() = coinCascade()
