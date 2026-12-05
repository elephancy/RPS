import { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowRight, Check, CirclePlus, Eraser, Flame, LockKeyhole, Moon, RotateCcw, Sun, Undo2, X } from 'lucide-react';
import { API_BASE } from '../../api';
import { NonogramGridIcon, QueensCrownIcon, TangoIcon, ZipPathIcon } from '../../components/SvgSymbols';
import { ActionButton, PageFrame, PageHero, StatCard } from '../../components/ui/page';
import { useAuth } from '../../context/AuthContext';
import soundEngine from '../../utils/soundEngine';

const PUZZLES = {
  queens: { label: 'Queens', icon: QueensCrownIcon, rule: 'Place one queen in each row, column, and color. Queens cannot touch. Tap to cycle ×, crown, and empty.' },
  nonogram: { label: 'Nonogram', icon: NonogramGridIcon, rule: 'Fill consecutive groups to match the clues on each line. Tap to cycle fill, ×, and empty.' },
  tango: { label: 'Tango', icon: TangoIcon, rule: 'Put three suns and three moons in each line, with no three alike in a row. Match pairs at = and oppose them at ×.' },
  zip: { label: 'Zip', icon: ZipPathIcon, rule: 'Connect checkpoints in order, visiting every tile once. Tap or drag to extend. Tap an earlier tile to backtrack.' },
};
const REGIONS = ['#f9a8d4', '#a5b4fc', '#6ee7b7', '#fcd34d', '#7dd3fc', '#fdba74'];
const format = new Intl.NumberFormat();
const position = (cell, size) => [Math.floor(cell / size), cell % size];
const sameEdge = (a, b, x, y) => (a === x && b === y) || (a === y && b === x);

async function puzzleRequest(token, endpoint, { body, signal } = {}) {
  const response = await fetch(`${API_BASE}/api/games/puzzles/${endpoint}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message || `Puzzle request failed (${response.status})`);
  return data;
}

function initialBoard(type, prompt) {
  if (type === 'zip') return [];
  const cells = Array(prompt.size ** 2).fill(0);
  if (type === 'queens') prompt.lockedQueens.forEach(({ row, col }) => { cells[row * prompt.size + col] = 2; });
  if (type === 'tango') prompt.givens.forEach(({ r, c, v }) => { cells[r * prompt.size + c] = v; });
  return cells;
}

function gridOf(cells, size) {
  return Array.from({ length: size }, (_, row) => cells.slice(row * size, (row + 1) * size));
}

function solutionFor(type, cells, size) {
  if (type === 'zip') return { path: cells.map(cell => position(cell, size)) };
  if (type === 'queens') return { queens: cells.flatMap((value, cell) => value === 2 ? [position(cell, size)] : []) };
  return { grid: gridOf(type === 'nonogram' ? cells.map(value => Number(value === 1)) : cells, size) };
}

function queensConflict(a, b, { size, regions }) {
  const [r1, c1] = position(a, size);
  const [r2, c2] = position(b, size);
  return r1 === r2 || c1 === c2 || regions[r1][c1] === regions[r2][c2]
    || Math.max(Math.abs(r1 - r2), Math.abs(c1 - c2)) <= 1;
}

function lineRuns(line) {
  const runs = [];
  let length = 0;
  for (const cell of [...line, 0]) {
    if (cell === 1) length++;
    else if (length) {
      runs.push(length);
      length = 0;
    }
  }
  return runs.join(',');
}

function Clues({ values, satisfied, vertical }) {
  return (
    <div className={`flex items-center justify-center text-xs font-black tabular-nums sm:text-sm ${vertical ? 'flex-col gap-px' : 'gap-1 sm:gap-1.5'} ${satisfied ? 'text-slate-400' : 'text-cyan-100'}`}
      aria-label={`${values.length ? values.join(', ') : '0'}${satisfied ? ', satisfied' : ''}`}>
      {(values.length ? values : [0]).map((value, i) => <span key={i}>{value}</span>)}
    </div>
  );
}

function Edge({ edge, size, wall }) {
  const horizontalPair = edge.r1 === edge.r2;
  const top = (edge.r1 + edge.r2 + 1) * 50 / size;
  const left = (edge.c1 + edge.c2 + 1) * 50 / size;
  return (
    <span className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 ${wall
      ? 'rounded-full bg-amber-200 shadow-[0_0_9px_#fbbf24]'
      : 'grid size-4 place-items-center rounded-full bg-slate-100 text-[10px] font-black leading-none text-slate-950 sm:size-5 sm:text-xs'}`}
      style={{ top: `${top}%`, left: `${left}%`, ...(wall && {
        width: horizontalPair ? '4px' : `${84 / size}%`, height: horizontalPair ? `${84 / size}%` : '4px',
      }) }}>
      {!wall && (edge.kind === '=' ? '=' : '×')}
    </span>
  );
}

function PuzzleGrid({ type, prompt, cells, serverConflicts, autoX, disabled, onEdit }) {
  const { size } = prompt;
  const isZip = type === 'zip';
  const isQueens = type === 'queens';
  const isTango = type === 'tango';
  const isNonogram = type === 'nonogram';
  const grid = gridOf(cells, size);
  const drag = useRef(null);
  const checkpoints = new Map(prompt.checkpoints?.map(({ r, c, number }) => [r * size + c, number]));
  const givens = new Set(isQueens ? prompt.lockedQueens.map(({ row, col }) => row * size + col) : prompt.givens?.map(({ r, c }) => r * size + c));
  const queens = isQueens ? cells.flatMap((value, cell) => value === 2 ? [cell] : []) : [];
  const conflicts = new Set(serverConflicts.map(([row, col]) => row * size + col));
  queens.forEach(cell => {
    if (queens.some(other => other !== cell && queensConflict(cell, other, prompt))) conflicts.add(cell);
  });

  function zipPointer(event, starting = false) {
    if (disabled || (!starting && drag.current?.pointerId !== event.pointerId)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const col = Math.floor((event.clientX - bounds.left) * size / bounds.width);
    const row = Math.floor((event.clientY - bounds.top) * size / bounds.height);
    if (col < 0 || row < 0 || col >= size || row >= size) return;
    const cell = row * size + col;
    if (!starting && drag.current.cell === cell) return;
    const previous = drag.current?.cell;
    drag.current = { cell, pointerId: event.pointerId };
    if (previous != null && !starting) {
      const [previousRow, previousCol] = position(previous, size);
      const direction = Math.sign(cell - previous);
      const step = previousRow === row ? direction : previousCol === col ? direction * size : 0;
      if (step) {
        for (let skipped = previous + step; skipped !== cell; skipped += step) onEdit(skipped);
      }
    }
    onEdit(cell);
  }

  function finishDrag(event) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  return (
    <div className="mx-auto grid w-full max-w-md items-stretch"
      style={{ gridTemplateColumns: isNonogram ? 'minmax(3.2rem, .85fr) 6fr' : '1fr' }}>
      {isNonogram && <>
        <div />
        <div className="grid pb-1" style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}>
          {prompt.colClues.map((clues, col) => <Clues key={col} values={clues} vertical satisfied={lineRuns(grid.map(row => row[col])) === clues.join(',')} />)}
        </div>
        <div className="grid pr-1" style={{ gridTemplateRows: `repeat(${size}, minmax(0, 1fr))` }}>
          {prompt.rowClues.map((clues, row) => <Clues key={row} values={clues} satisfied={lineRuns(grid[row]) === clues.join(',')} />)}
        </div>
      </>}
      <div className={`relative grid aspect-square select-none overflow-hidden rounded-lg border border-slate-500 bg-slate-950 ${isZip ? 'touch-none' : ''}`}
        role="group" aria-label={`${size} by ${size} ${PUZZLES[type].label} board`}
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${size}, minmax(0, 1fr))` }}
        onPointerDown={isZip ? event => {
          if (disabled || event.button !== 0 || drag.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          zipPointer(event, true);
        } : undefined}
        onPointerMove={isZip ? event => zipPointer(event) : undefined}
        onPointerUp={isZip ? finishDrag : undefined}
        onPointerCancel={isZip ? finishDrag : undefined}
        onLostPointerCapture={isZip ? finishDrag : undefined}>
        {Array.from({ length: size ** 2 }, (_, cell) => {
          const [r, c] = position(cell, size);
          const value = isZip ? cells.includes(cell) : cells[cell];
          const fixed = givens.has(cell);
          const autoMark = isQueens && autoX && value === 0 && queens.some(queen => queensConflict(cell, queen, prompt));
          const mark = (isQueens && (value === 1 || autoMark)) || (isNonogram && value === 2);
          const checkpoint = checkpoints.get(cell);
          const conflict = conflicts.has(cell);
          const region = isQueens ? prompt.regions[r][c] : null;
          const symbol = isQueens && value === 2 ? 'queen' : mark ? 'marked'
            : isTango && value ? (value === 1 ? 'sun' : 'moon')
              : isNonogram && value === 1 ? 'filled' : isZip && value ? 'path' : 'empty';
          return (
            <button key={cell} type="button" disabled={disabled || fixed}
              onClick={event => { if (!isZip || event.detail === 0) onEdit(cell); }}
              aria-label={`Row ${r + 1}, column ${c + 1}, ${symbol}${fixed ? ', locked' : ''}${region != null ? `, region ${region + 1}` : ''}${checkpoint ? `, checkpoint ${checkpoint}` : ''}${conflict ? ', conflict' : ''}`}
              style={isQueens ? { backgroundColor: REGIONS[region] } : undefined}
              className={`relative grid min-h-0 place-items-center border border-slate-950/60 enabled:hover:brightness-125 focus-visible:z-20 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white ${isQueens ? 'text-slate-950' : isNonogram && value === 1 ? 'bg-cyan-300 text-slate-950' : fixed ? 'bg-slate-700' : 'bg-slate-800 text-slate-200'}`}>
              {isQueens && value === 2 && <QueensCrownIcon className="size-3/5 drop-shadow-[0_1px_1px_#020617]" />}
              {mark && <X className={`size-2/5 ${autoMark ? 'opacity-40' : ''}`} strokeWidth={2.5} />}
              {isTango && value === 1 && <Sun className="size-3/5 fill-amber-400/35 text-amber-300" />}
              {isTango && value === 2 && <Moon className="size-3/5 fill-cyan-400/35 text-cyan-200" />}
              {checkpoint && <span className={`z-10 grid size-6 place-items-center rounded-full border text-xs font-black sm:size-8 sm:text-sm ${value ? 'border-white bg-cyan-200 text-slate-950' : 'border-slate-500 bg-slate-950 text-white'}`}>{checkpoint}</span>}
              {fixed && <LockKeyhole className="absolute right-0.5 top-0.5 size-2.5 sm:size-3" />}
              {conflict && <span className="pointer-events-none absolute inset-0 z-10 border-2 border-red-500 bg-red-600/25 motion-safe:animate-pulse" />}
            </button>
          );
        })}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {isZip && cells.length > 0 && (
            <svg className="absolute inset-0 size-full drop-shadow-[0_0_6px_#22d3ee]" viewBox={`0 0 ${size} ${size}`}>
              <polyline points={cells.map(cell => {
                const [r, c] = position(cell, size);
                return `${c + 0.5},${r + 0.5}`;
              }).join(' ')} fill="none" stroke="#67e8f9" strokeWidth=".22" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {(isZip ? prompt.walls : isTango ? prompt.constraints : []).map((edge, i) => <Edge key={i} edge={edge} size={size} wall={isZip} />)}
        </div>
      </div>
    </div>
  );
}

function ToolButton({ icon: Icon, label, onClick, disabled }) {
  return <ActionButton aria-label={label} title={label} onClick={onClick} disabled={disabled}><Icon size={18} /></ActionButton>;
}

export default function PuzzleRush() {
  const { token, syncBalance } = useAuth();
  const [type, setType] = useState('queens');
  const [difficulty, setDifficulty] = useState('standard');
  const [puzzle, setPuzzle] = useState(null);
  const [stats, setStats] = useState(null);
  const [board, setBoard] = useState({ cells: [], past: [] });
  const [autoX, setAutoX] = useState(false);
  const [conflicts, setConflicts] = useState([]);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const [version, setVersion] = useState(0);
  const pending = useRef(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    puzzleRequest(token, 'stats', { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setStats(previous => previous ?? data);
    }).catch(() => {
      // The board response also carries the current streak and daily count.
    });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setPuzzle(null);
    setLoadError('');
    setMessage('');
    setConflicts([]);
    setResult(null);
    puzzleRequest(token, `next?type=${type}&difficulty=${difficulty}`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setBoard({ cells: initialBoard(data.type, data.prompt), past: [] });
      setPuzzle(data);
      setStats(previous => ({ ...previous, currentStreak: data.streak.current, bestStreak: data.streak.best, solvedToday: data.streak.solvedToday }));
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [difficulty, token, type, version]);

  function newBoard() {
    if (pending.current) return;
    setPuzzle(null);
    setVersion(value => value + 1);
  }

  function edit(cell) {
    if (pending.current || !puzzle || result) return;
    setMessage('');
    setConflicts([]);
    setBoard(previous => {
      const { cells, past } = previous;
      const { prompt } = puzzle;
      let next;
      if (type === 'zip') {
        const existing = cells.indexOf(cell);
        if (existing >= 0) {
          if (existing === cells.length - 1) return previous;
          next = cells.slice(0, existing + 1);
        } else {
          const { size, checkpoints, walls } = prompt;
          const last = cells.at(-1);
          const [r, c] = position(cell, size);
          const number = checkpoints.find(point => point.r === r && point.c === c)?.number;
          if (last == null) {
            if (number !== 1) return previous;
          } else {
            const [pr, pc] = position(last, size);
            const lastNumber = checkpoints.filter(point => cells.includes(point.r * size + point.c)).length;
            if (Math.abs(r - pr) + Math.abs(c - pc) !== 1 || lastNumber === checkpoints.length ||
                walls.some(edge => sameEdge(cell, last, edge.r1 * size + edge.c1, edge.r2 * size + edge.c2)) ||
                (number != null && number !== lastNumber + 1) ||
                (number === checkpoints.length && cells.length !== size ** 2 - 1)) return previous;
          }
          next = [...cells, cell];
        }
      } else {
        const [row, col] = position(cell, prompt.size);
        if (type === 'queens' && prompt.lockedQueens.some(point => point.row === row && point.col === col) ||
            type === 'tango' && prompt.givens.some(point => point.r === row && point.c === col)) return previous;
        next = cells.slice();
        next[cell] = (next[cell] + 1) % 3;
      }
      return { cells: next, past: [...past, cells] };
    });
  }

  function reset(undo) {
    if (!puzzle || result || pending.current) return;
    setConflicts([]);
    setMessage('');
    setBoard(previous => undo
      ? { cells: previous.past.at(-1) ?? previous.cells, past: previous.past.slice(0, -1) }
      : { cells: initialBoard(type, puzzle.prompt), past: [...previous.past, previous.cells] });
  }

  async function solve() {
    if (!puzzle || result || pending.current) return;
    pending.current = true;
    setChecking(true);
    setMessage('');
    setConflicts([]);
    try {
      const data = await puzzleRequest(token, 'solve', { body: {
        puzzleId: puzzle.puzzleId,
        solution: solutionFor(type, board.cells, puzzle.prompt.size),
      } });
      if (data.valid === true) {
        setResult(data);
        setStats(previous => ({ ...previous, currentStreak: data.streak, bestStreak: Math.max(previous?.bestStreak ?? 0, data.streak), solvedToday: (previous?.solvedToday ?? 0) + 1 }));
        syncBalance(data.balance);
        soundEngine.win(data.streak >= 3);
        confetti({ particleCount: 62, spread: 66, origin: { y: 0.68 }, colors: ['#67e8f9', '#f9a8d4', '#fde68a'], disableForReducedMotion: true });
        void puzzleRequest(token, 'stats').then(fresh => setStats(previous =>
          previous?.currentStreak === fresh.currentStreak ? fresh : previous
        )).catch(() => {});
      } else {
        setConflicts(data.conflicts ?? []);
        setMessage(data.message || 'Check the marked cells and try again.');
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }

  return (
    <PageFrame className="bg-[radial-gradient(ellipse_at_top,#192845,#090e1c_62%)]">
      <PageHero title="Infinite Visual Puzzles" actions={<>
        <StatCard label="Streak" value={<span className="inline-flex items-center gap-1.5"><Flame size={18} /> {stats?.currentStreak ?? '–'}</span>} tone="text-amber-100" />
        <StatCard label="Solved Today" value={stats?.solvedToday ?? '–'} tone="text-cyan-100" />
      </>} />
      <section className="glass-card mx-auto max-w-2xl space-y-4 p-3 sm:p-6">
        <nav aria-label="Puzzle type" className="grid grid-cols-4 gap-1 rounded-xl bg-black/30 p-1">
          {Object.entries(PUZZLES).map(([id, { label, icon: Icon }]) => (
            <button key={id} type="button" disabled={checking} aria-pressed={type === id}
              onClick={() => { if (type !== id) { setPuzzle(null); setType(id); } }}
              className={`flex flex-col items-center gap-1 rounded-lg py-2 text-xs font-bold sm:text-sm ${type === id ? 'bg-cyan-300/15 text-cyan-100' : 'text-slate-300 enabled:hover:bg-white/10'}`}>
              <Icon className="size-6" />{label}
            </button>
          ))}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div aria-label="Difficulty" role="group" className="flex rounded-full border border-white/10 bg-black/25 p-1">
            {['standard', 'hard'].map(id => (
              <button key={id} type="button" aria-pressed={difficulty === id} disabled={checking}
                onClick={() => { if (difficulty !== id) { setPuzzle(null); setDifficulty(id); } }}
                className={`rounded-full px-3 py-1 text-sm font-bold capitalize ${difficulty === id ? 'bg-amber-300/20 text-amber-100' : 'text-slate-300'}`}>
                {id}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            <ToolButton icon={Undo2} label="Undo" onClick={() => reset(true)} disabled={!board.past.length || !puzzle || checking || Boolean(result)} />
            <ToolButton icon={Eraser} label="Clear board" onClick={() => reset(false)} disabled={!puzzle || checking || Boolean(result)} />
            <ToolButton icon={CirclePlus} label="New board" onClick={newBoard} disabled={checking} />
          </div>
        </div>
        <p className="text-sm text-slate-300">{PUZZLES[type].rule}</p>
        {type === 'queens' && <button type="button" aria-pressed={autoX} onClick={() => setAutoX(value => !value)}
          className={`rounded-full border px-3 py-1 text-xs font-bold ${autoX ? 'border-cyan-300/60 bg-cyan-300/15 text-cyan-100' : 'border-white/15 text-slate-300'}`}>Auto ×</button>}
        {loadError ? (
          <div className="flex items-center justify-between gap-2 text-rose-200">
            <p role="alert">{loadError}</p>
            <ToolButton icon={RotateCcw} label="Retry loading puzzle" onClick={newBoard} />
          </div>
        ) : puzzle ? (
          <PuzzleGrid key={puzzle.puzzleId} type={type} prompt={puzzle.prompt} cells={board.cells}
            autoX={autoX} serverConflicts={conflicts} disabled={checking || Boolean(result)} onEdit={edit} />
        ) : <p className="py-10 text-center" role="status">Loading puzzle…</p>}
        {message && <p className="text-center text-sm text-rose-200" role="alert">{message}</p>}
        {result && <div role="status" className="rounded-xl border border-amber-300/30 bg-amber-400/10 p-3 text-center text-amber-100 motion-safe:animate-bam-slam">
          <p className="text-xl font-black">+{format.format(result.reward)} coins</p>
          <p className="inline-flex items-center gap-1 text-sm"><Flame size={16} /> Streak {result.streak}</p>
        </div>}
        {puzzle && <div className="flex justify-center">
          {result ? <ActionButton variant="cyan" onClick={newBoard}><span className="inline-flex items-center gap-2">Next Puzzle <ArrowRight size={18} /></span></ActionButton>
            : <ActionButton variant="cyan" disabled={checking} onClick={solve}><span className="inline-flex items-center gap-2"><Check size={18} /> {checking ? 'Checking…' : 'Check board'}</span></ActionButton>}
        </div>}
      </section>
    </PageFrame>
  );
}
