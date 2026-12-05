package me.elfeel.rps.ui.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.findViewTreeViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.*
import me.elfeel.rps.RpsAppState
import me.elfeel.rps.data.RpsRepository
import me.elfeel.rps.data.VisualPuzzleNextResponse
import me.elfeel.rps.data.VisualPuzzleSolveRequest
import me.elfeel.rps.data.VisualPuzzleSolveResponse
import me.elfeel.rps.ui.audio.LocalSoundHaptics
import me.elfeel.rps.ui.components.BamCardSlam
import me.elfeel.rps.ui.components.IconActionChip
import me.elfeel.rps.ui.theme.*
import java.text.NumberFormat
import kotlin.math.abs
import kotlin.math.max

// Retain the existing route while sharing its activity-owned authenticated repository.
@Composable
internal fun PuzzlesScreen() {
    val owner = checkNotNull(LocalView.current.findViewTreeViewModelStoreOwner())
    PuzzlesScreen(viewModel<RpsAppState>(viewModelStoreOwner = owner).repository)
}

@Composable
@OptIn(ExperimentalFoundationApi::class, ExperimentalMaterial3Api::class)
fun PuzzlesScreen(repository: RpsRepository) {
    var type by rememberSaveable { mutableStateOf("queens") }
    var difficulty by rememberSaveable { mutableStateOf("standard") }
    var generation by remember { mutableIntStateOf(0) }
    var puzzle by remember(repository) { mutableStateOf<VisualPuzzleNextResponse?>(null) }
    var board by remember(repository) { mutableStateOf<PuzzleBoard?>(null) }
    var state by remember(repository) { mutableStateOf(PuzzleMove()) }
    var history by remember { mutableStateOf<List<PuzzleMove>>(emptyList()) }
    var serverConflicts by remember { mutableStateOf<Set<Int>>(emptySet()) }
    var win by remember { mutableStateOf<VisualPuzzleSolveResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var submitting by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var streak by remember { mutableIntStateOf(0) }
    var solvedToday by remember { mutableIntStateOf(0) }
    var fillMode by rememberSaveable { mutableStateOf(true) }
    var refreshing by remember { mutableStateOf(false) }
    var refreshOutcome by remember { mutableStateOf<String?>(null) }
    var refreshFailed by remember { mutableStateOf(false) }
    val winReveal = remember { BringIntoViewRequester() }
    val flameScale = remember { Animatable(1f) }
    val reducedMotion = LocalReducedMotion.current
    val scope = rememberCoroutineScope()
    val sound = LocalSoundHaptics.current
    val busy = loading || submitting

    LaunchedEffect(win, reducedMotion) {
        flameScale.snapTo(1f)
        if (win != null && !reducedMotion) {
            flameScale.animateTo(1.35f, tween(140))
            flameScale.animateTo(1f, tween(230))
        }
    }

    LaunchedEffect(repository) {
        try {
            val stats = repository.read { getPuzzleStats() }
            // A later next/solve response is the authoritative source for its active board.
            if (puzzle == null) { streak = stats.currentStreak; solvedToday = stats.solvedToday }
        } catch (error: CancellationException) { throw error }
        catch (_: Exception) { /* Loading a board supplies the same counters. */ }
    }

    LaunchedEffect(repository, type, difficulty, generation) {
        loading = true
        puzzle = null
        board = null
        win = null
        message = null
        refreshOutcome = null
        serverConflicts = emptySet()
        history = emptyList()
        try {
            val next = repository.read { getNextPuzzle(type, difficulty) }
            val decoded = PuzzleBoard.decode(next)
            puzzle = next
            board = decoded
            state = decoded.initial()
            streak = next.streak.current
            solvedToday = next.streak.solvedToday
            if (refreshing) { refreshFailed = false; refreshOutcome = "New board loaded." }
        } catch (error: CancellationException) { throw error }
        catch (error: Exception) {
            message = error.message ?: "Could not load this puzzle."
            if (refreshing) { refreshFailed = true; refreshOutcome = "Could not load a board. Pull to retry." }
        }
        finally { loading = false; refreshing = false }
    }

    fun move(next: PuzzleMove) {
        if (loading || submitting || win != null || next == state) return
        history = (history + state).takeLast(200)
        state = next
        serverConflicts = emptySet()
        message = null
        sound?.wheelTick()
    }
    fun touch(index: Int) {
        val current = board ?: return
        if (current.type == "zip") move(current.extendPath(state, index))
        else if (index !in current.fixed) {
            val value = state.cells[index]
            val target = if (fillMode) 1 else 2
            val next = if (current.type == "nonogram") if (value == target) 0 else target else (value + 1) % 3
            move(state.copy(cells = state.cells.toMutableList().also { it[index] = next }))
        }
    }
    val currentBoard = board
    val conflicts = serverConflicts + (currentBoard?.conflicts(state) ?: emptySet())
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = {
        if (!loading && !submitting && !refreshing) {
            refreshing = true; refreshOutcome = null
            if (board == null) generation++ else {
                val activeId = puzzle?.puzzleId
                val confirmedWin = win
                scope.launch {
                    try {
                        val stats = repository.read { getPuzzleStats() }
                        // Do not overwrite a solve or another board that completed during the refresh.
                        if (puzzle?.puzzleId == activeId && win == confirmedWin) {
                            streak = stats.currentStreak; solvedToday = stats.solvedToday
                        }
                        refreshFailed = false; refreshOutcome = "Stats updated."
                    } catch (error: CancellationException) { throw error }
                    catch (error: Exception) {
                        refreshFailed = true; refreshOutcome = error.message ?: "Could not refresh stats."
                    } finally { refreshing = false }
                }
            }
        }
    }, modifier = Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("PUZZLES", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f))
            Icon(Icons.Default.LocalFireDepartment, "Puzzle streak", tint = NeonAmber,
                modifier = Modifier.size(23.dp).graphicsLayer {
                    scaleX = flameScale.value
                    scaleY = flameScale.value
                })
            Text("$streak", color = NeonAmber, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(8.dp))
            Surface(shape = RoundedCornerShape(50), color = NeonEmerald.copy(alpha = .12f)) {
                Text("$solvedToday solved today", Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    color = NeonEmerald, style = MaterialTheme.typography.labelSmall)
            }
        }
        PuzzleToggleRow(listOf("queens" to "Queens", "nonogram" to "Nonogram", "tango" to "Tango", "zip" to "Zip"),
            type, !busy) { type = it }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) {
                PuzzleToggleRow(listOf("standard" to "Standard", "hard" to "Hard"), difficulty, !busy) { difficulty = it }
            }
            Spacer(Modifier.width(8.dp))
            IconActionChip(Icons.AutoMirrored.Filled.Undo, "Undo last move", {
                if (history.isNotEmpty()) {
                    state = history.last(); history = history.dropLast(1)
                    serverConflicts = emptySet(); message = null; sound?.wheelTick()
                }
            }, enabled = !busy && win == null && history.isNotEmpty())
            IconActionChip(Icons.Default.DeleteOutline, "Clear board", { currentBoard?.let { move(it.initial()) } },
                enabled = !busy && win == null && currentBoard != null)
            IconActionChip(Icons.Default.Add, "New puzzle", { generation++ }, enabled = !busy)
        }
        if (currentBoard != null) {
            Text(currentBoard.rules, color = MutedInk, style = MaterialTheme.typography.bodySmall)
            if (currentBoard.type == "nonogram") Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(fillMode, { fillMode = true }, label = { Text("Fill") },
                    leadingIcon = { Icon(Icons.Default.Check, null, Modifier.size(16.dp)) })
                FilterChip(!fillMode, { fillMode = false }, label = { Text("Mark X") },
                    leadingIcon = { Icon(Icons.Default.Close, null, Modifier.size(16.dp)) })
            }
            PuzzleTouchBoard(currentBoard, state, conflicts, !busy && win == null, ::touch)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(currentBoard.progress(state), color = MutedInk, style = MaterialTheme.typography.labelMedium)
                if (conflicts.isNotEmpty()) Text("${conflicts.size} conflicts", color = PuzzleConflict,
                    style = MaterialTheme.typography.labelMedium)
            }
        } else if (loading) Box(Modifier.fillMaxWidth().height(240.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = NeonCyan)
        }
        message?.let { Text(it, color = NeonPink, style = MaterialTheme.typography.bodySmall) }
        refreshOutcome?.let { Text(it, color = if (refreshFailed) NeonPink else MutedInk,
            style = MaterialTheme.typography.bodySmall) }
        val won = win
        if (won != null) {
            BamCardSlam(trigger = puzzle?.puzzleId, impactColor = NeonEmerald,
                modifier = Modifier.fillMaxWidth().bringIntoViewRequester(winReveal),
                onImpact = { sound?.winFanfare() }) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(PanelRaised)
                    .border(1.dp, NeonEmerald.copy(alpha = .7f), RoundedCornerShape(18.dp)).padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("SOLVED", color = NeonEmerald, fontWeight = FontWeight.Black, style = MaterialTheme.typography.headlineSmall)
                    Text("+${NumberFormat.getIntegerInstance().format(won.reward ?: 0)} coins  ·  $streak streak",
                        color = NeonAmber, fontWeight = FontWeight.Bold)
                    Button({ generation++ }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = !busy) {
                        Text("NEXT PUZZLE", fontWeight = FontWeight.Black)
                    }
                }
            }
            LaunchedEffect(puzzle?.puzzleId) {
                delay(180)
                winReveal.bringIntoView()
                delay(300)
                sound?.gemChime()
            }
            LaunchedEffect(repository, puzzle?.puzzleId, won) {
                screenRequest { repository.read { getPuzzleStats() } }.onSuccess { stats ->
                    streak = stats.currentStreak
                    solvedToday = stats.solvedToday
                }
            }
        } else if (currentBoard != null) {
            Button(enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), onClick = {
                if (loading || submitting || win != null) return@Button
                val active = puzzle ?: return@Button
                val submittedBoard = board ?: return@Button
                val submittedState = state
                submitting = true
                message = null
                scope.launch {
                    try {
                        val result = repository.mutate {
                            solvePuzzle(VisualPuzzleSolveRequest(active.puzzleId, submittedBoard.solution(submittedState)))
                        }
                        if (result.valid) {
                            win = result; streak = result.streak ?: streak + 1; solvedToday++; serverConflicts = emptySet()
                        } else {
                            serverConflicts = result.conflicts.mapNotNull { point ->
                                if (point.size == 2 && point.all { it in 0 until submittedBoard.n })
                                    point[0] * submittedBoard.n + point[1] else null
                            }.toSet()
                            message = result.message ?: "Check the highlighted cells and try again."
                        }
                    } catch (error: CancellationException) { throw error }
                    catch (error: Exception) { message = error.message ?: "Could not check this board. Try again." }
                    finally { submitting = false }
                }
            }) {
                if (submitting) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Text("CHECK BOARD", fontWeight = FontWeight.Bold)
            }
        } else if (!loading) Button({ generation++ }, Modifier.fillMaxWidth()) { Text("TRY AGAIN") }
        Spacer(Modifier.height(8.dp))
    }
    }
}

@Composable
private fun PuzzleToggleRow(options: List<Pair<String, String>>, selected: String, enabled: Boolean, onSelect: (String) -> Unit) {
    val visual = options.size == 4
    Row(Modifier.fillMaxWidth().selectableGroup().clip(RoundedCornerShape(12.dp)).background(PanelRaised).padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        options.forEach { (key, label) ->
            Box(Modifier.weight(1f).heightIn(min = if (visual) 54.dp else 42.dp).clip(RoundedCornerShape(9.dp))
                .background(if (selected == key) NeonCyan.copy(alpha = .17f) else Color.Transparent)
                .selectable(selected == key, enabled = enabled, role = Role.Tab) { onSelect(key) }
                .padding(horizontal = 3.dp), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    val tint = if (selected == key) NeonCyan else MutedInk
                    if (visual) when (key) {
                        "queens" -> CrownMark(Modifier.size(19.dp), tint)
                        "nonogram" -> Icon(Icons.Default.GridOn, null, Modifier.size(19.dp), tint = tint)
                        "tango" -> Icon(Icons.Default.WbSunny, null, Modifier.size(19.dp), tint = tint)
                        "zip" -> Icon(Icons.Default.Route, null, Modifier.size(19.dp), tint = tint)
                    }
                    Text(label, color = tint,
                        style = if (visual) MaterialTheme.typography.labelSmall else MaterialTheme.typography.labelMedium,
                        maxLines = 1, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

private data class PuzzleMove(val cells: List<Int> = emptyList(), val path: List<Int> = emptyList())
private data class PuzzleEdge(val a: Int, val b: Int, val equal: Boolean = false)
private data class PuzzleBoard(val type: String, val n: Int, val regions: List<Int> = emptyList(),
    val fixed: Map<Int, Int> = emptyMap(), val rowClues: List<List<Int>> = emptyList(),
    val colClues: List<List<Int>> = emptyList(), val edges: List<PuzzleEdge> = emptyList(),
    val checkpoints: Map<Int, Int> = emptyMap()) {
    val rules: String get() = when (type) {
        "queens" -> "One crown in each row, column and color. Crowns cannot touch. Tap: empty → X → crown."
        "nonogram" -> "Fill the runs shown beside each row and column. Separate runs with empty cells."
        "tango" -> "Three suns and three moons per row and column. No three alike together. = same, × opposite."
        else -> "Start at 1. Visit every cell once, passing numbers in order. Drag or tap; retrace to undo."
    }
    fun initial() = PuzzleMove(List(n * n) { fixed[it] ?: 0 })
    fun progress(state: PuzzleMove): String = when (type) {
        "queens" -> "${state.cells.count { it == 2 }} / $n crowns"
        "nonogram" -> "${rowClues.indices.count { runs(state.cells.subList(it * n, (it + 1) * n)) == rowClues[it] }} / $n rows matched"
        "tango" -> "${state.cells.count { it != 0 }} / ${n * n} tiles"
        else -> "${state.path.size} / ${n * n} cells · ${state.path.mapNotNull { checkpoints[it] }.maxOrNull() ?: 0} / ${checkpoints.size} checkpoints"
    }
    fun extendPath(state: PuzzleMove, cell: Int): PuzzleMove {
        if (cell !in 0 until n * n) return state
        val path = state.path
        val previousIndex = path.indexOf(cell)
        if (previousIndex >= 0) return state.copy(path = path.take(previousIndex + 1))
        if (path.isEmpty()) return if (checkpoints[cell] == 1) state.copy(path = listOf(cell)) else state
        val last = path.last()
        if (abs(last / n - cell / n) + abs(last % n - cell % n) != 1) return state
        if (edges.any { (it.a == last && it.b == cell) || (it.b == last && it.a == cell) }) return state
        val number = checkpoints[cell]
        val reached = path.mapNotNull { checkpoints[it] }.maxOrNull() ?: 0
        if (number != null && (number != reached + 1 || (number == checkpoints.size && path.size != n * n - 1))) return state
        return state.copy(path = path + cell)
    }
    fun conflicts(state: PuzzleMove): Set<Int> {
        if (state.cells.size != n * n) return emptySet()
        val bad = mutableSetOf<Int>()
        if (type == "queens") {
            val queens = state.cells.indices.filter { state.cells[it] == 2 }
            queens.forEachIndexed { index, a -> queens.drop(index + 1).forEach { b ->
                if (a / n == b / n || a % n == b % n || regions[a] == regions[b] ||
                    max(abs(a / n - b / n), abs(a % n - b % n)) <= 1) { bad += a; bad += b }
            } }
        } else if (type == "tango") {
            val lines = (0 until n).map { r -> (0 until n).map { r * n + it } } +
                (0 until n).map { c -> (0 until n).map { it * n + c } }
            lines.forEach { line ->
                if ((1..2).any { value -> line.count { state.cells[it] == value } > n / 2 }) bad += line
                line.windowed(3).forEach { triple ->
                    if (state.cells[triple[0]] != 0 && triple.map { state.cells[it] }.distinct().size == 1) bad += triple
                }
            }
            edges.forEach { edge ->
                val a = state.cells[edge.a]; val b = state.cells[edge.b]
                if (a != 0 && b != 0 && ((a == b) != edge.equal)) { bad += edge.a; bad += edge.b }
            }
        }
        return bad
    }
    fun solution(state: PuzzleMove): JsonObject = buildJsonObject {
        when (type) {
            "queens" -> put("queens", buildJsonArray { state.cells.forEachIndexed { i, value ->
                if (value == 2) add(buildJsonArray { add(i / n); add(i % n) })
            } })
            "zip" -> put("path", buildJsonArray { state.path.forEach { i -> add(buildJsonArray { add(i / n); add(i % n) }) } })
            else -> put("grid", buildJsonArray { repeat(n) { r -> add(buildJsonArray { repeat(n) { c ->
                val value = state.cells[r * n + c]
                add(if (type == "nonogram") if (value == 1) 1 else 0 else value)
            } }) } })
        }
    }
    companion object {
        fun decode(puzzle: VisualPuzzleNextResponse): PuzzleBoard {
            val prompt = puzzle.prompt
            val n = prompt.getValue("size").jsonPrimitive.int
            require(n in 5..7) { "Unsupported puzzle size." }
            fun objects(name: String) = prompt[name]?.jsonArray?.map { it.jsonObject } ?: emptyList()
            fun JsonObject.number(name: String) = getValue(name).jsonPrimitive.int
            fun JsonObject.cell(r: String, c: String): Int {
                val row = number(r); val col = number(c)
                require(row in 0 until n && col in 0 until n) { "Invalid puzzle coordinates." }
                return row * n + col
            }
            fun clues(name: String) = prompt[name]?.jsonArray?.map { row -> row.jsonArray.map { it.jsonPrimitive.int } } ?: emptyList()
            val regions = prompt["regions"]?.jsonArray?.flatMap { row -> row.jsonArray.map { it.jsonPrimitive.int } } ?: emptyList()
            val fixed = when (puzzle.type) {
                "queens" -> objects("lockedQueens").associate { it.cell("row", "col") to 2 }
                "tango" -> objects("givens").associate { it.cell("r", "c") to it.number("v") }
                else -> emptyMap()
            }
            val rows = clues("rowClues"); val columns = clues("colClues")
            require(puzzle.type in listOf("queens", "nonogram", "tango", "zip")) { "Unsupported puzzle type." }
            require(puzzle.type != "queens" || regions.size == n * n) { "Invalid region board." }
            require(puzzle.type != "nonogram" || (rows.size == n && columns.size == n)) { "Invalid clue board." }
            return PuzzleBoard(puzzle.type, n, regions, fixed, rows, columns,
                objects(if (puzzle.type == "zip") "walls" else "constraints").map {
                    PuzzleEdge(it.cell("r1", "c1"), it.cell("r2", "c2"), it["kind"]?.jsonPrimitive?.content == "=")
                }, objects("checkpoints").associate { it.cell("r", "c") to it.number("number") })
        }
    }
}

private fun runs(line: List<Int>): List<Int> {
    val result = mutableListOf<Int>(); var run = 0
    (line + 0).forEach { value -> if (value == 1) run++ else if (run > 0) { result += run; run = 0 } }
    return result
}

@Composable
private fun PuzzleTouchBoard(board: PuzzleBoard, state: PuzzleMove, conflicts: Set<Int>, enabled: Boolean, onCell: (Int) -> Unit) {
    val nonogram = board.type == "nonogram"
    Column(Modifier.widthIn(max = 520.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        if (nonogram) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Spacer(Modifier.width(48.dp))
            repeat(board.n) { c ->
                val satisfied = runs((0 until board.n).map { state.cells[it * board.n + c] }) == board.colClues[c]
                Text(board.colClues[c].ifEmpty { listOf(0) }.joinToString("\n"), Modifier.weight(1f).padding(bottom = 7.dp),
                    textAlign = TextAlign.Center, color = if (satisfied) MutedInk.copy(alpha = .38f) else Ink,
                    fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold)
            }
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val cell = (maxWidth - if (nonogram) 48.dp else 0.dp) / board.n
            Row(Modifier.fillMaxWidth()) {
                if (nonogram) Column(Modifier.width(48.dp)) {
                    repeat(board.n) { r ->
                        val satisfied = runs(state.cells.subList(r * board.n, (r + 1) * board.n)) == board.rowClues[r]
                        Box(Modifier.fillMaxWidth().height(cell).padding(end = 5.dp), contentAlignment = Alignment.CenterEnd) {
                            Text(board.rowClues[r].ifEmpty { listOf(0) }.joinToString(" "),
                                color = if (satisfied) MutedInk.copy(alpha = .38f) else Ink,
                                fontSize = 11.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.End)
                        }
                    }
                }
                PuzzleGrid(board, state, conflicts, enabled, onCell, Modifier.weight(1f).aspectRatio(1f), cell)
            }
        }
    }
}

private val QueenRegions = listOf(Color(0xFFEC7BBA), Color(0xFF58D5C9), Color(0xFFF4BC65),
    Color(0xFF9B8DEB), Color(0xFF7BB5F2), Color(0xFFB7D96B), Color(0xFFF18B7C))
private val PuzzleConflict = Color(0xFFFF4F62)

@Composable
private fun PuzzleGrid(board: PuzzleBoard, state: PuzzleMove, conflicts: Set<Int>, enabled: Boolean,
    onCell: (Int) -> Unit, modifier: Modifier, cell: Dp) {
    val latestTouch by rememberUpdatedState(onCell)
    val zipTouch = if (board.type != "zip" || !enabled) Modifier else Modifier.pointerInput(board, enabled) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            fun hit(point: Offset): Int? {
                if (point.x < 0 || point.y < 0 || point.x >= size.width || point.y >= size.height) return null
                return (point.y * board.n / size.height).toInt() * board.n + (point.x * board.n / size.width).toInt()
            }
            var previous = hit(down.position)
            previous?.let(latestTouch)
            down.consume()
            do {
                val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                if (change.isConsumed) break
                if (change.pressed) {
                    val next = hit(change.position)
                    if (next != null && next != previous) {
                        // Interpolate straight skipped cells on fast drags without cutting a diagonal.
                        val from = previous
                        if (from != null && (from / board.n == next / board.n || from % board.n == next % board.n)) {
                            val step = if (from / board.n == next / board.n) if (next > from) 1 else -1
                                else if (next > from) board.n else -board.n
                            var at = from + step
                            while (at != next) { latestTouch(at); at += step }
                        }
                        latestTouch(next); previous = next
                    }
                    change.consume()
                }
            } while (change.pressed)
        }
    }
    Box(modifier.then(zipTouch).clip(RoundedCornerShape(12.dp)).background(Panel).border(1.dp, Outline, RoundedCornerShape(12.dp))) {
        repeat(board.n * board.n) { index ->
            val value = state.cells.getOrElse(index) { 0 }; val fixed = index in board.fixed; val onPath = index in state.path
            val background = when {
                board.type == "queens" -> QueenRegions[board.regions[index].mod(QueenRegions.size)].copy(alpha = .85f)
                board.type == "nonogram" && value == 1 -> NeonCyan.copy(alpha = .85f)
                board.type == "zip" && onPath -> NeonCyan.copy(alpha = .10f)
                else -> PanelRaised
            }
            val description = "Row ${index / board.n + 1}, column ${index % board.n + 1}, " + when (board.type) {
                "queens" -> "region ${board.regions[index] + 1}, ${if (fixed) "locked crown" else when (value) { 2 -> "crown"; 1 -> "X"; else -> "empty" }}"
                "nonogram" -> when (value) { 1 -> "filled"; 2 -> "X"; else -> "empty" }
                "tango" -> (if (fixed) "pinned " else "") + when (value) { 1 -> "sun"; 2 -> "moon"; else -> "empty" }
                else -> (board.checkpoints[index]?.let { "checkpoint $it, " } ?: "") + if (onPath) "on path" else "unvisited"
            } + if (index in conflicts) ", conflict" else ""
            var interaction = Modifier.semantics {
                contentDescription = description; role = Role.Button
                if (enabled && !fixed && board.type == "zip") onClick("Extend or retrace path") { latestTouch(index); true }
            }
            if (board.type != "zip") interaction = interaction.clickable(enabled = enabled && !fixed) { onCell(index) }
            Box(Modifier.offset(x = cell * (index % board.n), y = cell * (index / board.n)).size(cell).padding(1.dp)
                .background(background, RoundedCornerShape(4.dp)).then(interaction), contentAlignment = Alignment.Center) {
                when (board.type) {
                    "queens" -> when (value) {
                        2 -> CrownMark(Modifier.size(cell * .57f), Obsidian)
                        1 -> Icon(Icons.Default.Close, null, Modifier.size(cell * .36f), tint = Obsidian.copy(alpha = .65f))
                    }
                    "nonogram" -> if (value == 2) Icon(Icons.Default.Close, null, Modifier.size(cell * .43f), tint = MutedInk)
                    "tango" -> if (value != 0) TangoMark(value == 1, Modifier.size(cell * .53f))
                }
                if (fixed) Icon(Icons.Default.Lock, null, Modifier.align(Alignment.BottomEnd).padding(3.dp).size(10.dp),
                    tint = if (board.type == "queens") Obsidian else MutedInk)
                if (index in conflicts) Box(Modifier.fillMaxSize().border(2.dp, PuzzleConflict, RoundedCornerShape(4.dp)))
            }
        }
        Canvas(Modifier.matchParentSize()) {
            val unit = size.width / board.n
            fun centerOf(index: Int) = Offset((index % board.n + .5f) * unit, (index / board.n + .5f) * unit)
            if (board.type == "queens") repeat(board.n * board.n) { index ->
                val r = index / board.n; val c = index % board.n
                if (c < board.n - 1 && board.regions[index] != board.regions[index + 1])
                    drawLine(Obsidian, Offset((c + 1) * unit, r * unit), Offset((c + 1) * unit, (r + 1) * unit), 2.dp.toPx())
                if (r < board.n - 1 && board.regions[index] != board.regions[index + board.n])
                    drawLine(Obsidian, Offset(c * unit, (r + 1) * unit), Offset((c + 1) * unit, (r + 1) * unit), 2.dp.toPx())
            }
            if (board.type == "zip") {
                state.path.zipWithNext().forEach { (a, b) ->
                    drawLine(NeonCyan.copy(alpha = .17f), centerOf(a), centerOf(b), unit * .3f, StrokeCap.Round)
                    drawLine(NeonCyan, centerOf(a), centerOf(b), unit * .105f, StrokeCap.Round)
                }
                state.path.lastOrNull()?.let { drawCircle(Ink, unit * .075f, centerOf(it)) }
                board.edges.forEach { edge ->
                    val middle = (centerOf(edge.a) + centerOf(edge.b)) / 2f
                    val delta = if (edge.a / board.n == edge.b / board.n) Offset(0f, unit * .40f) else Offset(unit * .40f, 0f)
                    drawLine(Obsidian, middle - delta, middle + delta, 7.dp.toPx(), StrokeCap.Round)
                    drawLine(NeonPink, middle - delta, middle + delta, 3.dp.toPx(), StrokeCap.Round)
                }
            }
        }
        if (board.type == "tango") board.edges.forEach { edge ->
            val x = cell * ((edge.a % board.n + edge.b % board.n + 1) / 2f) - 9.dp
            val y = cell * ((edge.a / board.n + edge.b / board.n + 1) / 2f) - 9.dp
            Box(Modifier.offset(x, y).size(18.dp).background(Obsidian, CircleShape).semantics {
                contentDescription = "${if (edge.equal) "Equal" else "Opposite"} constraint between row ${edge.a / board.n + 1} column ${edge.a % board.n + 1} and row ${edge.b / board.n + 1} column ${edge.b % board.n + 1}"
            }, contentAlignment = Alignment.Center) {
                Text(if (edge.equal) "=" else "×", color = Ink, fontSize = 14.sp, lineHeight = 16.sp, fontWeight = FontWeight.Black)
            }
        }
        if (board.type == "zip") board.checkpoints.forEach { (index, number) ->
            Box(Modifier.offset(x = cell * (index % board.n) + cell * .23f, y = cell * (index / board.n) + cell * .23f)
                .size(cell * .54f).background(if (index in state.path) NeonCyan else Ink, CircleShape), contentAlignment = Alignment.Center) {
                Text("$number", color = Obsidian, fontWeight = FontWeight.Black, fontSize = 16.sp)
            }
        }
    }
}

@Composable
private fun CrownMark(modifier: Modifier, color: Color) {
    Canvas(modifier) {
        val w = size.width; val h = size.height
        val crown = Path().apply {
            moveTo(w * .13f, h * .73f); lineTo(w * .04f, h * .23f); lineTo(w * .30f, h * .43f)
            lineTo(w * .5f, h * .09f); lineTo(w * .70f, h * .43f); lineTo(w * .96f, h * .23f)
            lineTo(w * .87f, h * .73f); close()
        }
        drawPath(crown, color)
        drawLine(color, Offset(w * .17f, h * .87f), Offset(w * .83f, h * .87f), h * .10f, StrokeCap.Round)
    }
}

@Composable
private fun TangoMark(sun: Boolean, modifier: Modifier) {
    Canvas(modifier) {
        val radius = size.minDimension * .30f
        if (sun) {
            drawCircle(NeonAmber, radius)
            repeat(8) { ray ->
                val angle = ray * Math.PI / 4
                val direction = Offset(kotlin.math.cos(angle).toFloat(), kotlin.math.sin(angle).toFloat())
                drawLine(NeonAmber, center + direction * radius * 1.3f, center + direction * radius * 1.65f, 2.dp.toPx(), StrokeCap.Round)
            }
        } else {
            drawCircle(NeonCyan, radius * 1.35f)
            drawCircle(PanelRaised, radius * 1.18f, center + Offset(radius * .65f, -radius * .35f))
            drawCircle(NeonCyan.copy(alpha = .2f), radius * 1.55f, style = Stroke(1.dp.toPx()))
        }
    }
}
