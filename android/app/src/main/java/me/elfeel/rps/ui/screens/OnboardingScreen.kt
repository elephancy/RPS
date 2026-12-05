package me.elfeel.rps.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import me.elfeel.rps.data.OpenPackResponse
import me.elfeel.rps.data.RpsApiException
import me.elfeel.rps.data.RpsJson
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.FoilPackRipper
import me.elfeel.rps.ui.components.HeraldicBadgeArt
import me.elfeel.rps.ui.components.HolographicFoilCard
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*

private data class TutorialCard(
    val title: String,
    val accent: Color,
    val primary: ImageVector,
    val highlights: List<Pair<ImageVector, String>>
)

private val tutorialCards = listOf(
    TutorialCard("The Arena", NeonPink, Icons.Filled.SportsEsports, listOf(
        Icons.Filled.Bolt to "Wager coins in high-risk arcade games and RPS duels.",
        Icons.Filled.Extension to "Solve endless visual puzzles to build a separate streak."
    )),
    TutorialCard("Packs & Vaults", NeonAmber, Icons.Filled.AutoAwesome, listOf(
        Icons.Filled.Style to "Open packs to collect and upgrade Member Cards.",
        Icons.Filled.Diamond to "Pull live Member Stocks. Stock Vaults guarantee three drops."
    )),
    TutorialCard("Market & Reactions", NeonCyan, Icons.AutoMirrored.Filled.TrendingUp, listOf(
        Icons.Filled.CandlestickChart to "Buy or sell Member Stock instantly with game coins.",
        Icons.Filled.Favorite to "Track group reactions and compete for daily coin prizes."
    ))
)

@Composable
fun OnboardingScreen(repository: RpsRepository, replay: Boolean = false, onFinished: () -> Unit) {
    val stats by repository.userStats.collectAsStateWithLifecycle()
    val initialPage = if (!replay && stats?.starterPackClaimed == true) tutorialCards.size else 0
    val pager = rememberPagerState(initialPage = initialPage) { tutorialCards.size + 1 }
    val scope = rememberCoroutineScope()
    val action = rememberFeatureAction()
    val sound = LocalSoundHaptics.current
    var receiptJson by rememberSaveable { mutableStateOf<String?>(null) }
    val receipt = remember(receiptJson) { receiptJson?.let { RpsJson.decodeFromString<OpenPackResponse>(it) } }
    var alreadyClaimed by rememberSaveable { mutableStateOf(false) }
    var finishingFailed by rememberSaveable { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    val claimed = receipt != null || alreadyClaimed || stats?.starterPackClaimed == true
    val finalPage = pager.currentPage == tutorialCards.size

    fun stepTo(page: Int) {
        sound?.chip()
        scope.launch { pager.scrollToPage(page) }
    }

    suspend fun markCompleted() {
        finishingFailed = true
        repository.completeOnboarding()
        finishingFailed = false
    }

    fun finish() {
        if (repository.userStats.value?.onboardingCompleted == true) {
            onFinished()
        } else {
            action.run {
                markCompleted()
                onFinished()
            }
        }
    }

    fun claim() = action.run {
        try {
            val pack = repository.claimStarterPack()
            receiptJson = RpsJson.encodeToString(OpenPackResponse.serializer(), pack)
        } catch (error: RpsApiException) {
            if (error.status != 409 || error.details?.code != "STARTER_PACK_ALREADY_CLAIMED") throw error
            alreadyClaimed = true
        } finally {
            attempt++
        }
        if (stats?.onboardingCompleted != true) markCompleted()
    }

    BackHandler {
        if (!action.busy) {
            when {
                finishingFailed || stats?.onboardingCompleted == true -> onFinished()
                pager.currentPage > 0 && !claimed -> stepTo(pager.currentPage - 1)
                else -> finish()
            }
        }
    }

    Column(
        Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(PanelRaised, Obsidian, Obsidian)))
            .padding(horizontal = 18.dp, vertical = 8.dp)
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            RpsMark(Modifier.size(40.dp))
            Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
                repeat(pager.pageCount) { index ->
                    val selected = index == pager.currentPage
                    Box(Modifier.size(width = if (selected) 24.dp else 7.dp, height = 7.dp)
                        .background(if (selected) NeonPink else Outline, CircleShape))
                }
            }
            Box(Modifier.widthIn(min = 64.dp), contentAlignment = Alignment.CenterEnd) {
                if (replay || !claimed || finishingFailed && !action.busy) {
                    TextButton(
                        enabled = !action.busy,
                        onClick = { if (finishingFailed) onFinished() else finish() }
                    ) { Text(if (replay) "Close" else if (finishingFailed) "Enter Arena" else "Skip") }
                }
            }
        }
        HorizontalPager(
            state = pager,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            userScrollEnabled = !action.busy && (replay || !finalPage && !claimed),
            verticalAlignment = Alignment.Top
        ) { page ->
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                if (page < tutorialCards.size) {
                    TutorialFeatureCard(tutorialCards[page])
                } else when {
                    receipt != null -> StarterRewards(receipt)
                    claimed -> {
                        Icon(Icons.Filled.CheckCircle, null, Modifier.size(62.dp), tint = NeonEmerald)
                        Text("Starter pack claimed", style = MaterialTheme.typography.headlineSmall)
                        Text("Your rewards are in your collection and portfolio.", color = MutedInk)
                    }
                    else -> {
                        Text("Rip Your Free Member Stock Pack", style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Black)
                        Text("1 Member Stock share, 2 Member Cards and 250 coins", color = MutedInk,
                            style = MaterialTheme.typography.bodyMedium)
                        Spacer(Modifier.height(12.dp))
                        key(attempt) {
                            FoilPackRipper(::claim, Modifier.widthIn(max = 232.dp).fillMaxWidth(.74f),
                                enabled = !action.busy)
                        }
                        Text("Swipe the top seam or tap the pack", Modifier.padding(top = 12.dp),
                            color = NeonCyan, style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }
        action.error?.let {
            Text(it, Modifier.padding(vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite },
                color = MaterialTheme.colorScheme.error)
        }
        if (action.busy) LinearProgressIndicator(Modifier.fillMaxWidth().padding(bottom = 6.dp))
        Row(
            Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (pager.currentPage > 0 && (replay || !claimed)) {
                IconActionChip(Icons.AutoMirrored.Filled.ArrowBack, "Previous step",
                    { stepTo(pager.currentPage - 1) }, enabled = !action.busy)
            }
            when {
                !finalPage -> Button(
                    onClick = { stepTo(pager.currentPage + 1) },
                    modifier = Modifier.weight(1f), enabled = !action.busy
                ) {
                    Text(if (pager.currentPage == tutorialCards.lastIndex && !claimed) "Get my starter pack" else "Next")
                    Icon(Icons.AutoMirrored.Filled.ArrowForward, null, Modifier.padding(start = 8.dp).size(18.dp))
                }
                claimed -> Button(onClick = ::finish, modifier = Modifier.weight(1f), enabled = !action.busy) {
                    Text(if (replay) "Return to Profile" else if (finishingFailed && !action.busy) "Retry finishing tutorial" else "Enter Arena")
                }
                else -> Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun TutorialFeatureCard(card: TutorialCard) {
    HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = card.accent, animateSheen = false) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(13.dp)) {
            Box(
                Modifier.fillMaxWidth().height(118.dp).background(
                    Brush.radialGradient(listOf(card.accent.copy(alpha = .25f), Color.Transparent))
                ),
                contentAlignment = Alignment.Center
            ) {
                HeraldicBadgeArt("Arena", card.title, card.accent, Modifier.size(118.dp))
                Box(Modifier.size(56.dp).background(Obsidian, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(card.primary, null, Modifier.size(34.dp), tint = card.accent)
                }
            }
            Text(card.title, color = Ink, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
            card.highlights.forEach { (icon, description) ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(icon, null, Modifier.size(23.dp), tint = card.accent)
                    Text(description, color = MutedInk, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable
private fun StarterRewards(pack: OpenPackResponse) {
    Text("Starter pack opened", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
    Spacer(Modifier.height(16.dp))
    BamCardSlam(pack, Modifier.fillMaxWidth(), impactColor = NeonAmber) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            pack.stockDrops.forEach { stock ->
                StarterRewardCard(stock.name,
                    "${stock.symbol} · ${stock.shares} ${if (stock.shares == 1) "share" else "shares"}",
                    stock.tier, stock.memberSlug, rewardColor(stock.rarity), Modifier.fillMaxWidth())
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                pack.pulls.forEach { card ->
                    StarterRewardCard(card.name, "Member Card · ${card.rarity}", card.tier, card.cardKey,
                        rewardColor(card.rarity), Modifier.weight(1f))
                }
            }
            if (pack.bonusCoins > 0.0) {
                HolographicFoilCard(Modifier.fillMaxWidth(), rarityColor = NeonAmber) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.MonetizationOn, null, tint = NeonAmber)
                        Text("+${featureCoins(pack.bonusCoins)} coins", color = NeonAmber, fontWeight = FontWeight.Black)
                    }
                }
            }
        }
    }
}

@Composable
private fun StarterRewardCard(
    title: String, detail: String, tier: String, slug: String, color: Color, modifier: Modifier
) {
    HolographicFoilCard(modifier, rarityColor = color) {
        Row(
            Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            HeraldicBadgeArt(tier, slug, color, Modifier.size(43.dp))
            Column(Modifier.weight(1f)) {
                Text(title, color = Ink, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(detail, color = color, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

private fun rewardColor(rarity: String): Color = when (rarity.lowercase()) {
    "anomaly", "mythic" -> NeonPink
    "legendary" -> NeonAmber
    "epic" -> Color(0xFFB7A0FF)
    "rare" -> NeonCyan
    "uncommon" -> NeonEmerald
    else -> Ink
}
