package me.elfeel.rps.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.StoreInventoryEntry
import me.elfeel.rps.data.StoreItem
import me.elfeel.rps.data.StorePurchaseRequest
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*

private enum class StoreCategory(val label: String, val icon: ImageVector) {
    POWER_UPS("Power-ups", Icons.Filled.Bolt),
    BADGES("Badges", Icons.Filled.EmojiEvents),
    CONSUMABLES("Consumables", Icons.Filled.AutoAwesome),
    INVENTORY("Inventory", Icons.Filled.Inventory2),
    COSMETICS("Cosmetics", Icons.Filled.Style);

    fun includes(item: StoreItem): Boolean = when (this) {
        POWER_UPS -> item.type == "power-up"
        BADGES -> item.type == "badge"
        CONSUMABLES -> item.consumable
        INVENTORY -> false
        COSMETICS -> item.type == "cosmetic"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StoreScreen(repository: RpsRepository) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val sound = LocalSoundHaptics.current
    val action = rememberFeatureAction()
    var category by rememberSaveable { mutableStateOf(StoreCategory.POWER_UPS) }
    var catalog by remember { mutableStateOf<List<StoreItem>?>(null) }
    var inventory by remember { mutableStateOf<List<StoreInventoryEntry>>(emptyList()) }
    var refreshing by remember { mutableStateOf(false) }
    var storeBalance by remember { mutableStateOf<Double?>(null) }
    val balance = storeBalance ?: stats?.balance

    fun refresh() = action.run {
        refreshing = true
        try {
            coroutineScope {
                val items = async { repository.read { getStoreItems() } }
                val store = async { repository.read { getUserStore() } }
                val available = items.await()
                val account = store.await()
                catalog = available
                inventory = account.inventory
                storeBalance = account.balance
            }
        } finally {
            refreshing = false
        }
    }

    fun purchase(item: StoreItem) = action.run {
        val result = repository.mutate { purchaseStoreItem(StorePurchaseRequest(item.id)) }
        storeBalance = result.balance
        inventory = result.inventory
        catalog = catalog?.map {
            if (it.id == item.id && it.stock != null) it.copy(stock = (it.stock - 1).coerceAtLeast(0)) else it
        }
        action.message = "Purchased ${result.purchasedItem?.name ?: item.name}"
        sound?.coinCascade()
    }

    fun activate(item: StoreItem) = action.run {
        val result = repository.read { consumeStoreItem(item.id) }
        inventory = inventory.mapNotNull { entry ->
            when {
                entry.item?.id != item.id -> entry
                entry.quantity > 1 -> entry.copy(quantity = entry.quantity - 1)
                else -> null
            }
        }
        action.message = result.message
        sound?.gemChime()
    }

    LaunchedEffect(repository) { refresh() }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Storefront, null, Modifier.size(25.dp), tint = NeonAmber)
            Text("Store", Modifier.weight(1f).padding(start = 8.dp),
                style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
            IconActionChip(Icons.Filled.Refresh, "Refresh store", ::refresh, enabled = !action.busy,
                tint = NeonCyan)
        }
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(StoreCategory.entries, key = { it.name }) { filter ->
                FilterChip(
                    selected = category == filter,
                    onClick = {
                        sound?.chip()
                        category = filter
                    },
                    label = { Text(filter.label) },
                    leadingIcon = { Icon(filter.icon, null, Modifier.size(17.dp)) }
                )
            }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) { FeatureNotice(action) }
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = ::refresh,
            modifier = Modifier.fillMaxWidth().weight(1f)
        ) {
            LazyColumn(
                Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (category == StoreCategory.INVENTORY) {
                    val owned = inventory.filter { it.item != null && it.quantity > 0 }
                    if (catalog != null && owned.isEmpty()) item { Text("Your inventory is empty.", color = MutedInk) }
                    items(owned, key = { requireNotNull(it.item).id }) { entry ->
                        val item = requireNotNull(entry.item)
                        StoreTile(item, "Owned · ${entry.quantity}") {
                            if (item.consumable && !item.effectType.isNullOrBlank()) {
                                FilledTonalButton(onClick = { activate(item) }, enabled = !action.busy) {
                                    Icon(Icons.Filled.Bolt, null, Modifier.size(16.dp))
                                    Text("Activate")
                                }
                            }
                        }
                    }
                } else {
                    val items = catalog.orEmpty().filter(category::includes)
                    if (catalog != null && items.isEmpty()) item { Text("No items in this category.", color = MutedInk) }
                    items(items, key = { it.id }) { item ->
                        val price = item.price
                        val soldOut = item.stock != null && item.stock <= 0
                        StoreTile(item, when {
                            soldOut -> "Sold out"
                            item.stock != null -> "${item.stock} in stock"
                            else -> null
                        }) {
                            if (price != null) {
                                FilledTonalButton(
                                    onClick = { purchase(item) },
                                    enabled = !action.busy && !soldOut && balance != null && price <= balance
                                ) {
                                    Icon(Icons.Filled.MonetizationOn, null, Modifier.size(16.dp), tint = NeonAmber)
                                    Spacer(Modifier.width(4.dp))
                                    Text(featureCoins(price), modifier = Modifier.semantics {
                                        contentDescription = "Buy ${item.name} for ${featureCoins(price)} coins"
                                    })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StoreTile(item: StoreItem, detail: String?, action: @Composable () -> Unit) {
    val icon = when (item.type) {
        "badge" -> Icons.Filled.EmojiEvents
        "power-up" -> Icons.Filled.Bolt
        else -> Icons.Filled.AutoAwesome
    }
    val accent: Color = if (item.type == "badge") NeonAmber else NeonCyan
    Surface(shape = RoundedCornerShape(16.dp), color = Panel, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    Modifier.size(42.dp).background(accent.copy(alpha = .14f), RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) { Icon(icon, null, tint = accent) }
                Column(Modifier.weight(1f)) {
                    Text(item.name, fontWeight = FontWeight.Bold)
                    detail?.let { Text(it, color = accent, style = MaterialTheme.typography.labelMedium) }
                }
                action()
            }
            item.description?.takeIf(String::isNotBlank)?.let {
                Text(it, color = MutedInk, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}
