import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownUp, ChartNoAxesCombined, CircleDot, Coins, Dices, Flag, Flame, Layers, LoaderCircle, Play, Plus, RotateCcw, ShieldCheck, Spade } from 'lucide-react';
import toast from 'react-hot-toast';
import { API_BASE } from '../../api';
import QuickBetBar from '../../components/QuickBetBar';
import RollingBalance from '../../components/RollingBalance';
import { DragonTowerIcon, PlinkoIcon, SlotVectorSymbol } from '../../components/SvgSymbols';
import { PageFrame } from '../../components/ui/page';
import { useAuth } from '../../context/AuthContext';
import soundEngine from '../../utils/soundEngine';

const GAMES = [
  { id: 'crash', label: 'Crash', icon: ChartNoAxesCombined, Component: Crash },
  { id: 'blackjack', label: 'Blackjack', icon: Spade, Component: Blackjack },
  { id: 'roulette', label: 'Roulette', icon: CircleDot, Component: Roulette },
  { id: 'slots', label: 'Slots', icon: Layers, Component: Slots },
  { id: 'coin-flip', label: 'Coin Flip', icon: Coins, Component: CoinFlip },
  { id: 'higher-lower', label: 'Higher / Lower', icon: ArrowDownUp, Component: HigherLower },
  { id: 'dice-duel', label: 'Dice Duel', icon: Dices, Component: DiceDuel },
  { id: 'bot-race', label: 'Bot Race', icon: Flag, Component: BotRace },
  { id: 'plinko', label: 'Plinko', icon: PlinkoIcon, Component: Plinko },
  { id: 'tower', label: 'Dragon Tower', icon: DragonTowerIcon, Component: Tower },
];

const MAX_BET = 100000;
const STAGE = 'glass-card p-4 sm:p-5';
const BUTTON = 'btn-primary w-full px-4 py-3.5 text-sm disabled:cursor-not-allowed disabled:opacity-45';
const PILL = 'min-h-10 rounded-xl border px-3 py-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 disabled:opacity-55';
const SELECTED = 'border-cyan-300/55 bg-cyan-300/15 text-cyan-100';
const UNSELECTED = 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10';
const number = new Intl.NumberFormat();

async function gameRequest(token, endpoint, body, signal) {
  const response = await fetch(`${API_BASE}/api/games/${endpoint}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.message || `Game request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export default function Casino() {
  const { token, user, syncBalance } = useAuth();
  const [params, setParams] = useSearchParams();
  const queue = useRef(Promise.resolve());
  const selector = useRef(null);
  const selected = GAMES.find(({ id }) => id === params.get('game')) ?? GAMES[0];
  const [visited, setVisited] = useState(() => new Set([selected.id]));

  const post = useCallback((endpoint, body) => {
    // Apply balances in the same order as mutations, including when switching games mid-round.
    const action = queue.current.then(async () => {
      const data = await gameRequest(token, endpoint, body);
      syncBalance(data.balance, data.winStreak == null ? null : { winStreak: data.winStreak });
      return data;
    });
    queue.current = action.catch(() => {});
    return action;
  }, [token, syncBalance]);

  useEffect(() => {
    setVisited((previous) => previous.has(selected.id) ? previous : new Set([...previous, selected.id]));
    const nav = selector.current;
    const current = nav.querySelector('[aria-current="true"]');
    const bounds = nav.getBoundingClientRect();
    const chip = current.getBoundingClientRect();
    if (chip.left < bounds.left) nav.scrollLeft += chip.left - bounds.left;
    if (chip.right > bounds.right) nav.scrollLeft += chip.right - bounds.right;
  }, [selected.id]);

  return (
    <PageFrame className="bg-[radial-gradient(ellipse_at_top_right,#192748_0%,#0a1121_42%,#060911_80%)]">
      <div className="mx-auto max-w-5xl">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-3xl font-black tracking-tight sm:text-5xl">Casino &amp; Risk Desk</h1>
          <div className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-2 text-amber-100">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/75">Bankroll</div>
            <RollingBalance value={user?.balance || 0} className="text-xl" />
          </div>
        </header>

        <nav ref={selector} className="mb-4 flex gap-2 overflow-x-auto px-1 pb-2 lg:grid lg:grid-cols-5" aria-label="Casino games">
          {GAMES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={selected.id === id ? 'true' : undefined}
              onClick={() => {
                if (selected.id === id && params.get('game') === id) return;
                setParams((previous) => {
                  const next = new URLSearchParams(previous);
                  next.set('game', id);
                  return next;
                });
              }}
              className={`${PILL} flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap lg:px-1 ${selected.id === id ? SELECTED : UNSELECTED}`}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        {GAMES.filter(({ id }) => id === selected.id || visited.has(id)).map(({ id, label, Component }) => (
          <section key={id} hidden={id !== selected.id} aria-label={label}>
            <Component active={id === selected.id} post={post} />
          </section>
        ))}
      </div>
    </PageFrame>
  );
}

function isValidBet(bet, balance) {
  const amount = Number(bet);
  return Number.isInteger(amount) && amount >= 1 && amount <= Math.min(balance ?? 0, MAX_BET);
}

function useHotkeys(active, bindings) {
  useEffect(() => {
    if (!active) return;
    function handleKey(event) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest?.('input, select, textarea, [contenteditable], [role="textbox"]')) return;
      if (event.key === ' ' && event.target.closest?.('button:not([data-cashout]), a')) return;
      const action = bindings[event.key.toLowerCase()];
      if (action) {
        event.preventDefault();
        action();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [active, bindings]);
}

function GameTitle({ title, children }) {
  return (
    <div>
      <h2 className="text-2xl font-black tracking-tight sm:text-3xl">{title}</h2>
      <p className="mt-1 text-sm text-slate-300">{children}</p>
    </div>
  );
}

function Choices({ label, options, value, onChange, disabled, className = '' }) {
  return (
    <div role="group" aria-label={label} className={`${className} flex flex-wrap gap-2`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          aria-pressed={option.value === value}
          className={`${PILL} ${option.value === value ? SELECTED : UNSELECTED}`}
          onClick={() => {
            soundEngine.chip();
            onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function RoundResult({ result, detail }) {
  const won = result?.won ?? result?.win;
  return (
    <div role="status" className={`text-center text-sm font-semibold ${won ? 'text-emerald-200' : 'text-slate-300'}`}>
      {result && (
        <>
          {detail && <span className="mr-2 text-white">{detail}</span>}
          {won ? `+${number.format(result.payout)} coins` : 'No payout'}
        </>
      )}
    </div>
  );
}

const CRASH_RATE = 0.065;
const MIN_MANUAL_CASHOUT = 1.01;
const MIN_AUTO_CASHOUT = 1.05;
const CRASH_CAP = 50;
const CRASH_CHECK = CRASH_CAP + 0.01;
const MAX_AUTO_ATTEMPTS = 3;

function crashMultiplier(startedAt) {
  const elapsed = Math.max(0, (Date.now() - startedAt) / 1000);
  return Math.exp(CRASH_RATE * elapsed);
}

function crashTime(value) {
  return Math.log(Math.max(1, value)) / CRASH_RATE;
}

function manualCashoutMultiplier(multiplier) {
  return Math.max(MIN_MANUAL_CASHOUT, Math.floor(Math.min(CRASH_CHECK, multiplier) * 100) / 100);
}

function payoutEstimate(bet, multiplier) {
  const gross = Math.floor(bet * multiplier);
  return gross - Math.floor(gross * 0.02);
}

function crashColor(value) {
  if (value < 1.5) return 'border-rose-300/25 bg-rose-400/10 text-rose-200';
  if (value < 3) return 'border-cyan-300/25 bg-cyan-400/10 text-cyan-200';
  if (value < 10) return 'border-emerald-300/25 bg-emerald-400/10 text-emerald-200';
  return 'border-amber-300/25 bg-amber-400/10 text-amber-200';
}

function drawCrash(ctx, width, height, multiplier, color, showCurve) {
  ctx.clearRect(0, 0, width, height);
  const left = 20;
  const right = width - 18;
  const top = 33;
  const bottom = height - 23;
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const x = left + (right - left) * i / 5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let i = 0; i <= 4; i++) {
    const y = top + (bottom - top) * i / 4;
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.strokeStyle = '#283b51';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (showCurve) {
    const elapsed = crashTime(multiplier);
    const timeRange = Math.max(12, elapsed + 2.5);
    const valueRange = Math.max(1, (multiplier - 1) * 1.2);
    let x = left;
    let y = bottom;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 1; step <= 44; step++) {
      const seconds = elapsed * step / 44;
      x = left + (right - left) * seconds / timeRange;
      y = bottom - (bottom - top) * (Math.exp(CRASH_RATE * seconds) - 1) / valueRange;
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.font = `900 ${Math.min(68, Math.max(37, width / 10))}px ui-monospace, monospace`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  ctx.fillText(`${multiplier.toFixed(2)}x`, left + 10, top + 13);
}

function CrashCanvas({ active, flight, outcome, payoutRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const color = outcome ? (outcome.won ? '#6ee7b7' : '#fda4af') : '#67e8f9';
    let frame;
    let width;
    let height;
    let lastDraw = -Infinity;
    let lastTick = -Infinity;
    let lastPayout;

    function draw(now) {
      if (!width || !height || (motionPreference.matches && now - lastDraw < 250)) return;
      lastDraw = now;
      const multiplier = flight
        ? Math.min(CRASH_CHECK, crashMultiplier(flight.startedAt))
        : (outcome?.won ? outcome.cashedOutAt : outcome?.crashPoint) ?? 1;
      drawCrash(ctx, width, height, multiplier, color, !flight || !motionPreference.matches);
      const payout = flight && payoutEstimate(flight.bet, manualCashoutMultiplier(multiplier));
      if (payout !== lastPayout && payoutRef.current) {
        payoutRef.current.textContent = `(+${number.format(payout)} coins)`;
        lastPayout = payout;
      }
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      lastDraw = -Infinity;
      draw(performance.now());
    }

    function animate(now) {
      draw(now);
      if (!document.hidden && now - lastTick >= 720) {
        const pitch = 0.65 + Math.min(1.35, crashTime(crashMultiplier(flight.startedAt)) / 22);
        soundEngine.tick(pitch);
        lastTick = now;
      }
      frame = requestAnimationFrame(animate);
    }

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    if (flight) frame = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [active, flight, outcome, payoutRef]);

  return <canvas ref={canvasRef} aria-hidden="true" className="block h-56 w-full sm:h-72" />;
}

function Crash({ active, post }) {
  const { token, user, refreshUser } = useAuth();
  const [bet, setBet] = useState('');
  const [lastBet, setLastBet] = useState(null);
  const [auto, setAuto] = useState('');
  const [history, setHistory] = useState([]);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [starting, setStarting] = useState(false);
  const [settling, setSettling] = useState(false);
  const [flight, setFlight] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [cashError, setCashError] = useState('');
  const opening = useRef(false);
  const live = useRef(null);
  const settlingRef = useRef(false);
  const payoutRef = useRef(null);
  const historyRequest = useRef(null);

  const refreshHistory = useCallback(async () => {
    if (!token) return;
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    try {
      const data = await gameRequest(token, 'crash/history', undefined, controller.signal);
      const entries = Array.isArray(data) ? data : data.history ?? data.multipliers ?? [];
      if (controller.signal.aborted) return;
      setHistory(entries
        .map((entry) => Number(entry?.crashPoint ?? entry?.multiplier ?? entry))
        .filter((point) => Number.isFinite(point) && point >= 1)
        .slice(0, 16));
      setHistoryUnavailable(false);
    } catch {
      if (!controller.signal.aborted) setHistoryUnavailable(true);
    }
  }, [token]);

  useEffect(() => {
    if (active) void refreshHistory();
  }, [active, refreshHistory]);

  useEffect(() => () => historyRequest.current?.abort(), []);

  const autoTarget = auto === '' ? null : Number(auto);
  const validAuto = autoTarget === null || (Number.isFinite(autoTarget) && autoTarget >= MIN_AUTO_CASHOUT && autoTarget <= CRASH_CAP);

  async function launch(event) {
    event.preventDefault();
    if (opening.current || live.current || !isValidBet(bet, user?.balance) || !validAuto) return;
    opening.current = true;
    setStarting(true);
    setOutcome(null);
    setCashError('');
    soundEngine.tap();
    try {
      const data = await post('crash/start', {
        betAmount: Number(bet),
        ...(autoTarget === null ? {} : { autoCashout: autoTarget }),
      });
      const startedAt = typeof data.startedAt === 'number' ? data.startedAt : Date.parse(data.startedAt);
      const round = {
        sessionId: data.sessionId,
        bet: data.bet ?? Number(bet),
        autoCashout: data.autoCashout ?? autoTarget,
        startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
        attempts: 0,
        retryAt: 0,
      };
      live.current = round;
      setLastBet(round.bet);
      setFlight(round);
    } catch (error) {
      toast.error(error.message);
      void refreshUser({ silent: true });
    } finally {
      opening.current = false;
      setStarting(false);
    }
  }

  const cashOut = useCallback(async (target) => {
    const round = live.current;
    if (!round || settlingRef.current) return;
    if (target !== undefined) {
      if (round.attempts >= MAX_AUTO_ATTEMPTS || Date.now() < round.retryAt) return;
      round.attempts++;
    }
    settlingRef.current = true;
    setSettling(true);
    setCashError('');
    const clientMultiplier = target ?? manualCashoutMultiplier(crashMultiplier(round.startedAt));
    try {
      const data = await post('crash/cashout', { sessionId: round.sessionId, clientMultiplier });
      live.current = null;
      setFlight(null);
      setOutcome(data);
      if (data.won) soundEngine.win(data.cashedOutAt >= 2.5);
      else soundEngine.explode();
      void refreshHistory();
    } catch (error) {
      if (error.status === 404) {
        live.current = null;
        setFlight(null);
        void refreshUser({ silent: true });
        void refreshHistory();
      }
      round.retryAt = Date.now() + 1800;
      if (error.status >= 400 && error.status < 500 && error.status !== 429) round.attempts = MAX_AUTO_ATTEMPTS;
      setCashError(error.message);
    } finally {
      settlingRef.current = false;
      setSettling(false);
    }
  }, [post, refreshHistory, refreshUser]);

  useEffect(() => {
    if (!flight) return;
    function checkFlight() {
      const multiplier = crashMultiplier(flight.startedAt);
      if (flight.autoCashout && multiplier >= flight.autoCashout) {
        void cashOut(flight.autoCashout);
      } else if (multiplier >= CRASH_CHECK) {
        void cashOut(CRASH_CHECK);
      }
    }
    checkFlight();
    const timer = window.setInterval(checkFlight, 120);
    document.addEventListener('visibilitychange', checkFlight);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkFlight);
    };
  }, [flight, cashOut]);

  useHotkeys(active && Boolean(flight) && !settling, { ' ': () => cashOut(), c: () => cashOut() });

  return (
    <form onSubmit={launch} className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
        <h3 className="shrink-0 text-xs font-semibold text-slate-300">Last rounds</h3>
        <div className="flex gap-1.5 overflow-x-auto py-1" aria-label="Recent crash multipliers">
          {history.map((point, index) => (
            <span key={index} className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-xs font-bold ${crashColor(point)}`}>
              {point.toFixed(2)}x
            </span>
          ))}
          {!history.length && (
            <span className="text-xs text-slate-400">{historyUnavailable ? 'History unavailable' : 'No recent results'}</span>
          )}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className={`${STAGE} relative flex min-w-0 flex-col overflow-hidden ${outcome && !outcome.won ? 'animate-impact-shake' : ''}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl font-black tracking-tight">Crash</h2>
            <span className={`text-xs font-bold uppercase tracking-wider ${flight ? 'text-cyan-200' : 'text-slate-400'}`}>
              {flight ? 'In flight' : outcome ? 'Settled' : 'Awaiting launch'}
            </span>
          </div>
          {outcome && (
            <div aria-hidden="true" className={`pointer-events-none absolute inset-0 rounded-[inherit] motion-safe:animate-[pulse_650ms_ease-out_1] ${outcome.won
              ? 'bg-emerald-300/5 shadow-[inset_0_0_55px_#34d39930]'
              : 'bg-rose-500/10 shadow-[inset_0_0_55px_#fb71854a]'}`} />
          )}
          <CrashCanvas active={active} flight={flight} outcome={outcome} payoutRef={payoutRef} />
          <div role="status" className="min-h-6 text-center text-sm font-bold">
            {outcome && (outcome.won ? (
              <span className="text-emerald-200">Cashed out at {Number(outcome.cashedOutAt).toFixed(2)}x · +{number.format(outcome.payout)} coins</span>
            ) : (
              <span className="text-rose-200">CRASHED @ {Number(outcome.crashPoint).toFixed(2)}x</span>
            ))}
          </div>
        </div>
        <div className={`${STAGE} space-y-3`}>
          <QuickBetBar value={bet} onChange={setBet} balance={user?.balance} min={1} lastBet={lastBet} disabled={starting || Boolean(flight)} compact />
          <label className="block text-sm font-semibold text-slate-200">
            Auto-Cashout
            <input
              type="number"
              inputMode="decimal"
              min={MIN_AUTO_CASHOUT}
              max={CRASH_CAP}
              step="0.01"
              placeholder="2.00x"
              value={auto}
              aria-describedby="crash-auto-help"
              onChange={(event) => setAuto(event.target.value)}
              disabled={starting || Boolean(flight)}
              className="mt-1 block w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-white focus-visible:outline-cyan-200 disabled:opacity-60"
            />
            <span id="crash-auto-help" className="mt-1 block text-xs font-normal text-slate-300">Leave blank for manual cashout.</span>
          </label>
          {flight ? (
            <button
              type="button"
              data-cashout
              aria-keyshortcuts="Space C"
              disabled={settling}
              onClick={() => cashOut()}
              className="min-h-14 w-full rounded-2xl border border-cyan-200/65 bg-cyan-200 px-3 py-3 font-black text-slate-950 shadow-[0_0_28px_#22d3ee60] disabled:opacity-60"
            >
              {settling ? 'Settling…' : 'CASH OUT NOW'}{' '}
              <span ref={payoutRef} hidden={settling} className="block text-sm font-bold tabular-nums">
                (+{number.format(payoutEstimate(flight.bet, MIN_MANUAL_CASHOUT))} coins)
              </span>
            </button>
          ) : (
            <button type="submit" className={BUTTON} disabled={starting || !validAuto || !isValidBet(bet, user?.balance)}>
              <span className="sr-only">{starting ? 'Launching…' : 'Launch round'}</span>
              {starting ? <LoaderCircle className="mx-auto size-5 motion-safe:animate-spin" /> : <Play className="mx-auto size-5" />}
            </button>
          )}
          {flight && <p className="text-center text-xs text-slate-400">Space / C to cash out</p>}
          {cashError && <p role="alert" className="text-sm text-rose-200">{cashError}</p>}
        </div>
      </div>
    </form>
  );
}


function PlayingCard({ rank, suit = '', hidden = false, delay = 0 }) {
  if (hidden) {
    return (
      <div aria-label="Face-down card" role="img" className="animate-bam-slam grid h-24 w-[4.25rem] place-items-center rounded-xl border border-cyan-300/30 bg-[repeating-linear-gradient(45deg,#121f36,#121f36_5px,#20334e_5px,#20334e_7px)]">
        <Spade size={20} className="text-cyan-200" aria-hidden="true" />
      </div>
    );
  }
  return (
    <div
      className={`animate-bam-slam relative grid h-24 w-[4.25rem] place-items-center rounded-xl border border-white/80 bg-slate-100 text-3xl font-black shadow-md ${['♥', '♦'].includes(suit) ? 'text-rose-700' : 'text-slate-950'}`}
      style={{ animationDelay: `${delay}ms`, animationFillMode: 'both' }}
    >
      {rank}
      {suit && <span className="absolute bottom-1.5 right-2 text-base">{suit}</span>}
    </div>
  );
}

function Hand({ title, cards, total, hidden, handNumber }) {
  return (
    <div className={STAGE}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-bold">{title}</h3>
        <span className="text-sm text-slate-300">{cards.length ? `Total ${total}` : '—'}</span>
      </div>
      <div className="flex min-h-24 flex-wrap items-center gap-2">
        {cards.map((card, index) => (
          <PlayingCard key={`${handNumber}-${index}-${card}`} rank={card.slice(0, -1)} suit={card.slice(-1)} delay={Math.min(index, 3) * 55} />
        ))}
        {hidden && <PlayingCard key={`${handNumber}-hidden`} hidden />}
        {!cards.length && <span className="text-sm text-slate-400">Waiting for cards</span>}
      </div>
    </div>
  );
}

function Blackjack({ active, post }) {
  const { token, user, refreshUser } = useAuth();
  const [bet, setBet] = useState('');
  const [lastBet, setLastBet] = useState(null);
  const [hand, setHand] = useState(null);
  const [handNumber, setHandNumber] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const pending = useRef(false);

  useEffect(() => {
    if (!active || !token || pending.current) return;
    const controller = new AbortController();
    gameRequest(token, 'blackjack', undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setHand(data.blackjack);
        setLoadError('');
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message);
      });
    return () => controller.abort();
  }, [active, token, reload]);

  async function submit(action) {
    if (pending.current || !hand) return;
    const dealing = action === 'start';
    if (dealing && (hand.active || !isValidBet(bet, user?.balance))) return;
    if (action === 'hit' && !hand.canHit) return;
    if (action === 'stand' && !hand.canStand) return;

    pending.current = true;
    setBusy(true);
    soundEngine.tap();
    try {
      const data = await post(`blackjack/${action}`, dealing ? { betAmount: Number(bet) } : {});
      const next = data.blackjack;
      if (dealing) {
        setHandNumber((previous) => previous + 1);
        setLastBet(Number(bet));
      }
      if (dealing || next.playerHand.length > hand.playerHand.length || next.dealerHand.length > hand.dealerHand.length) {
        soundEngine.cardSnap();
      }
      setHand(next);
      if (next.finished && next.result === 'player') soundEngine.win(next.playerTotal === 21);
      if (next.finished && next.result === 'dealer') soundEngine.loss();
    } catch (error) {
      toast.error(error.message);
      setHand(null);
      setReload(previous => previous + 1);
      void refreshUser({ silent: true });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  useHotkeys(active && !busy, {
    h: hand?.canHit ? () => submit('hit') : null,
    s: hand?.canStand ? () => submit('stand') : null,
  });

  const handActive = Boolean(hand?.active && !hand.finished);
  const messages = { player: 'You beat the dealer.', dealer: 'Dealer wins.', push: 'Push. Wager returned.' };

  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      void submit('start');
    }}>
      <GameTitle title="Blackjack">Beat the dealer. Hit with H or stand with S.</GameTitle>
      <div className="grid gap-3 sm:grid-cols-2">
        <Hand title="Dealer" cards={hand?.dealerHand ?? []} total={hand?.dealerTotal} hidden={handActive} handNumber={handNumber} />
        <Hand title="Your hand" cards={hand?.playerHand ?? []} total={hand?.playerTotal} handNumber={handNumber} />
      </div>
      <div role="status" className="min-h-5 text-center text-sm font-semibold text-slate-200">
        {hand?.finished ? messages[hand.result] : handActive ? 'Your move' : !hand && !loadError ? 'Loading hand…' : null}
      </div>
      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-rose-200">
          <span role="alert">{loadError}</span>
          <button type="button" className={`${PILL} ${UNSELECTED}`} onClick={() => {
            setLoadError('');
            setReload((previous) => previous + 1);
          }} aria-label="Reload hand" title="Reload hand"><RotateCcw size={17} /></button>
        </div>
      )}
      <div className={`${STAGE} space-y-3`}>
        <QuickBetBar value={bet} onChange={setBet} balance={user?.balance} min={1} lastBet={lastBet} disabled={busy || handActive} compact />
        {handActive ? (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className={BUTTON} onClick={() => submit('hit')} disabled={busy || !hand.canHit} aria-keyshortcuts="H" aria-label="Hit" title="Hit (H)"><Plus className="mx-auto size-5" /></button>
            <button type="button" className={`${PILL} ${UNSELECTED}`} onClick={() => submit('stand')} disabled={busy || !hand.canStand} aria-keyshortcuts="S" aria-label="Stand" title="Stand (S)"><ShieldCheck className="mx-auto size-5" /></button>
          </div>
        ) : (
          <button type="submit" className={BUTTON} disabled={busy || !hand || !isValidBet(bet, user?.balance)} aria-label="Deal" title="Deal"><Spade className="mx-auto size-5" /></button>
        )}
      </div>
    </form>
  );
}

function useRounds({ active, endpoint, post, present, repeatable = false }) {
  const { user } = useAuth();
  const balance = user?.balance ?? 0;
  const [bet, setBet] = useState('');
  const [lastBet, setLastBet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [repeat, setRepeat] = useState(false);
  const [repeatLimit, setRepeatLimit] = useState('1');
  const [roundIndex, setRoundIndex] = useState(0);
  const pending = useRef(false);
  const repeating = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      repeating.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) {
      repeating.current = false;
      setRepeat(false);
    }
  }, [active]);

  async function submit(event, pick) {
    event.preventDefault();
    if (pending.current || !isValidBet(bet, balance)) return;
    pending.current = true;
    setBusy(true);
    const betAmount = Number(bet);
    const limit = repeat ? Math.min(100, Math.max(1, Number(repeatLimit) || 1)) : 1;
    try {
      for (let index = 1; index <= limit; index++) {
        setRoundIndex(index);
        setResult(null);
        soundEngine.tap();
        const data = await post(endpoint, { betAmount, ...pick });
        if (!mounted.current) break;
        setLastBet(betAmount);
        await present?.(data);
        if (!mounted.current) break;
        if (data.won ?? data.win) soundEngine.win(data.payout >= 2.5 * betAmount);
        else soundEngine.loss();
        setResult(data);
        if (!repeating.current || data.balance < betAmount) break;
      }
    } catch (error) {
      if (mounted.current) toast.error(error.message);
    } finally {
      pending.current = false;
      repeating.current = false;
      if (mounted.current) {
        setBusy(false);
        setRepeat(false);
      }
    }
  }

  function changeRepeat(value) {
    repeating.current = value;
    setRepeat(value);
    if (!busy) setRoundIndex(0);
  }

  return { bet, setBet, balance, lastBet, busy, result, submit, repeatable, repeat, changeRepeat, repeatLimit, setRepeatLimit, roundIndex };
}

function Wager({ round, button, pendingLabel, icon: Icon, children }) {
  return (
    <div className={`${STAGE} space-y-3`}>
      {children}
      <QuickBetBar value={round.bet} onChange={round.setBet} balance={round.balance} min={1} lastBet={round.lastBet} disabled={round.busy} compact />
      {round.repeatable && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-300">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={round.repeat} onChange={(event) => round.changeRepeat(event.target.checked)} disabled={round.busy} />
            Auto-repeat
          </label>
          {round.repeat && (
            <>
              <label className="inline-flex items-center gap-2">
                Rounds
                <input type="number" min="1" max="100" value={round.repeatLimit} onChange={(event) => round.setRepeatLimit(event.target.value)} disabled={round.busy} className="w-16 rounded-lg border border-white/15 bg-black/35 px-2 py-1 text-white" />
              </label>
              {round.busy && (
                <button type="button" className="text-rose-200 underline underline-offset-4" onClick={() => round.changeRepeat(false)}>
                  Stop · {round.roundIndex}/{round.repeatLimit}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <button type="submit" className={BUTTON} disabled={round.busy || !isValidBet(round.bet, round.balance)} title={button}>
        <span className="sr-only">{round.busy ? pendingLabel : button}</span>
        {round.busy ? <LoaderCircle className="mx-auto size-5 motion-safe:animate-spin" /> : <Icon className="mx-auto size-5" />}
      </button>
    </div>
  );
}

function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

async function transformTo(element, start, end, duration, easing, tickTimes = []) {
  if (!element) return;
  element.style.transform = end;
  if (!motionAllowed() || !element.animate) return;
  const animation = element.animate([{ transform: start }, { transform: end }], { duration, easing });
  const ticks = tickTimes.map((time) => setTimeout(() => soundEngine.tick(), time));
  try {
    await animation.finished;
  } finally {
    ticks.forEach(clearTimeout);
  }
}

// Mirrors the public payout ladder. The POST response remains authoritative.
const PLINKO_PAYTABLE = {
  8: { low: [5.6, 2.2, 1.37, 0.85, 0.5], medium: [11, 2.9, 1.51, 0.65, 0.4], high: [25, 3.96, 1.25, 0.5, 0.2] },
  12: { low: [9, 3, 1.7, 1.25, 1.06, 0.99, 0.62], medium: [18, 5, 2.7, 1.62, 1.13, 0.82, 0.45], high: [45, 10, 4, 2.33, 1.19, 0.51, 0.2] },
  16: { low: [15, 4, 2.4, 1.65, 1.26, 1.19, 1.11, 0.93, 0.65], medium: [35, 12, 5, 2.55, 1.85, 1.4, 1.15, 0.78, 0.4], high: [110, 50, 15, 6.5, 3, 1.6, 0.9, 0.45, 0.2] },
};
const PLINKO_WIDTH = 540;
const PLINKO_GAP = 30;

function Plinko({ active, post }) {
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState('medium');
  const [drop, setDrop] = useState(null);
  const [landed, setLanded] = useState(false);
  const canvas = useRef(null);
  const form = useRef(null);
  const settledDrop = useRef(null);
  const height = 46 + rows * 23;
  const table = PLINKO_PAYTABLE[rows][risk];
  const present = (data) => new Promise(resolve => setDrop({ data, resolve }));
  const round = useRounds({ active, endpoint: 'plinko', post, present });

  useEffect(() => {
    const element = canvas.current;
    const ctx = element.getContext('2d');
    if (!ctx) {
      if (drop) setLanded(true);
      drop?.resolve();
      return;
    }
    const scale = Math.min(2, window.devicePixelRatio || 1);
    element.width = PLINKO_WIDTH * scale;
    element.height = height * scale;
    ctx.scale(scale, scale);

    const draw = (x, y, peg) => {
      ctx.clearRect(0, 0, PLINKO_WIDTH, height);
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col <= row; col++) {
          ctx.beginPath();
          ctx.fillStyle = row === peg ? '#c4b5fd' : '#6479ad';
          ctx.arc(PLINKO_WIDTH / 2 + (col - row / 2) * PLINKO_GAP, 24 + row * 23, 3.4, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
      ctx.save();
      ctx.shadowColor = '#f472b6';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.restore();
    };
    draw(PLINKO_WIDTH / 2, 13, -1);
    if (!drop) return;

    const offsets = [0];
    for (const direction of drop.data.path) offsets.push(offsets.at(-1) + (direction - 0.5) * PLINKO_GAP);
    let frame;
    let previousPeg = -1;
    const start = performance.now();
    const settle = () => {
      draw(PLINKO_WIDTH / 2 + offsets.at(-1), height - 8, -1);
      settledDrop.current = drop;
      setLanded(true);
      drop.resolve();
    };
    if (!motionAllowed() || !active || settledDrop.current === drop) {
      settle();
      return;
    }

    function animate(now) {
      const progress = (now - start) / 108;
      const peg = Math.floor(progress);
      if (peg >= offsets.length) {
        settle();
        return;
      }
      if (peg !== previousPeg && peg < rows) {
        soundEngine.tick(0.76 + peg * 0.045);
        previousPeg = peg;
      }
      const t = progress - peg;
      const x = offsets[peg] + ((offsets[peg + 1] ?? offsets[peg]) - offsets[peg]) * t;
      const y = 15 + peg * 23 + t * 23 - 8 * Math.sin(t * Math.PI);
      draw(PLINKO_WIDTH / 2 + x, y, peg);
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      drop.resolve();
    };
  }, [active, drop, height, rows]);

  const reset = () => {
    setDrop(null);
    setLanded(false);
  };
  const result = landed ? drop?.data : null;
  const delta = result ? result.payout - result.bet : 0;
  const playable = !round.busy && isValidBet(round.bet, round.balance);
  return (
    <form ref={form} className="space-y-4" onSubmit={event => {
      if (playable) reset();
      void round.submit(event, { rows, risk });
    }}>
      <GameTitle title="Plinko">Drop through the pegs. The outer pockets pay the most.</GameTitle>
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className={`${STAGE} relative min-w-0 overflow-hidden bg-slate-950/75`}>
          <div className="relative mx-auto max-w-[540px]">
            <canvas ref={canvas} className="block w-full" style={{ aspectRatio: `${PLINKO_WIDTH} / ${height}` }} aria-hidden="true" />
            <button type="button" disabled={!playable} aria-label={`Drop ball on ${rows}-row peg board`}
              onClick={() => form.current.requestSubmit()} className="absolute inset-x-0 top-0 rounded-lg enabled:cursor-pointer focus-visible:outline-cyan-300"
              style={{ aspectRatio: `${PLINKO_WIDTH} / ${height}` }} />
            <div className="mx-auto grid gap-px" style={{
              width: `${100 * (rows + 1) * PLINKO_GAP / PLINKO_WIDTH}%`,
              gridTemplateColumns: `repeat(${rows + 1}, minmax(0, 1fr))`,
            }}>
              {Array.from({ length: rows + 1 }, (_, bucket) => {
                const value = result?.bucket === bucket ? result.multiplier : table[Math.min(bucket, rows - bucket)];
                const selected = result?.bucket === bucket;
                return (
                  <span key={bucket} title={`${value}x`} className={`rounded-sm px-px py-1.5 text-center text-[clamp(0.45rem,1.45vw,0.7rem)] font-black tabular-nums ${selected ? 'z-10 bg-white text-slate-950 shadow-[0_0_24px_#f9a8d4] motion-safe:animate-bam-slam' : value >= 10 ? 'bg-fuchsia-400 text-fuchsia-950' : value >= 2 ? 'bg-amber-300 text-amber-950' : value >= 1 ? 'bg-teal-300 text-teal-950' : 'bg-slate-700 text-slate-100'}`}>
                    {value}
                  </span>
                );
              })}
            </div>
            {result && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-fuchsia-200/10 shadow-[inset_0_0_42px_#f472b655] motion-safe:animate-[pulse_500ms_ease-out_1]" />}
          </div>
          <p role="status" className={`mt-4 min-h-6 text-center font-black tabular-nums ${delta >= 0 ? 'text-emerald-200' : 'text-rose-200'}`}>
            {result ? <span className="inline-block motion-safe:animate-bam-slam">{result.multiplier}x · {delta >= 0 ? '+' : ''}{number.format(delta)} coins</span> : round.busy ? 'Ball in play…' : ''}
          </p>
        </div>
        <Wager round={round} icon={PlinkoIcon} button="Drop ball" pendingLabel="Dropping…">
          <Choices label="Rows" options={[8, 12, 16].map(value => ({ value, label: value }))} value={rows} onChange={value => { reset(); setRows(value); }} disabled={round.busy} />
          <Choices label="Risk" options={['low', 'medium', 'high'].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} value={risk} onChange={value => { reset(); setRisk(value); }} disabled={round.busy} />
        </Wager>
      </div>
    </form>
  );
}

const TOWER_DIFFICULTIES = [
  { value: 'easy', label: 'Easy', cols: 4 },
  { value: 'medium', label: 'Medium', cols: 3 },
  { value: 'hard', label: 'Hard', cols: 2 },
];

function Tower({ post }) {
  const { token, user, refreshUser } = useAuth();
  const [bet, setBet] = useState('');
  const [lastBet, setLastBet] = useState(null);
  const [difficulty, setDifficulty] = useState('easy');
  const [round, setRound] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setRestoring(true);
    setError('');
    gameRequest(token, 'tower/active', undefined, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setRound(data.active ? data : null);
      if (data.active) {
        setDifficulty(data.difficulty);
        setBet(String(data.bet));
        setLastBet(data.bet);
      }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setRestoring(false);
    });
    return () => controller.abort();
  }, [reload, token]);

  async function act(action, body) {
    if (pending.current || restoring || error) return;
    pending.current = true;
    setBusy(true);
    try {
      soundEngine.tap();
      const data = await post(`tower/${action}`, body);
      if (action === 'start') {
        setLastBet(data.bet);
        setRound({ ...data, active: true, revealedRows: [] });
      } else if (action === 'step') {
        const active = !data.exploded && !data.autoCashedOut;
        const reveal = { row: data.row, col: data.col, traps: data.traps };
        setRound(previous => ({ ...data, active, revealedRows: [...previous.revealedRows, reveal] }));
        if (data.exploded) soundEngine.explode();
        else if (data.autoCashedOut) soundEngine.win(true);
        else soundEngine.gemStep(data.currentRow);
      } else {
        setRound(previous => ({ ...previous, ...data, active: false, payout: data.reward }));
        soundEngine.win(data.multiplier >= 2.5);
      }
    } catch (failure) {
      toast.error(failure.message);
      // A lost response or a round resolved in another tab needs reconciliation.
      setRestoring(true);
      setReload(value => value + 1);
      void refreshUser({ silent: true });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const locked = restoring || busy || Boolean(error);
  const inRound = Boolean(round?.active);
  const cols = round?.cols ?? TOWER_DIFFICULTIES.find(option => option.value === difficulty).cols;
  const totalRows = round?.totalRows ?? 8;
  return (
    <div className="space-y-4">
      <GameTitle title="Dragon Tower">One trap on each floor. Climb, or take your coins.</GameTitle>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_19rem]">
        <div className={`${STAGE} space-y-1.5 bg-slate-950/75`}>
          {Array.from({ length: totalRows }, (_, index) => {
            const row = totalRows - index - 1;
            const reveal = round?.revealedRows.find(item => item.row === row);
            const traps = round?.allTraps?.[row] ?? reveal?.traps ?? [];
            const available = inRound && round.currentRow === row;
            const multiplier = Math.round(0.97 * (cols / (cols - 1)) ** (row + 1) * 100) / 100;
            return (
              <div key={row} className={`grid grid-cols-[3.8rem_1fr] gap-2 rounded-xl p-1 ${available ? 'bg-amber-300/10 ring-1 ring-amber-300/55' : ''}`}>
                <span className="self-center rounded-lg bg-black/50 px-1 py-1.5 text-center text-xs font-bold tabular-nums text-amber-100">{multiplier.toFixed(2)}x</span>
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                  {Array.from({ length: cols }, (_, col) => {
                    const trap = traps.includes(col);
                    const picked = reveal?.col === col;
                    const label = trap ? 'trap' : picked ? 'safe' : 'hidden';
                    return (
                      <button key={col} type="button" disabled={!available || locked} aria-label={`Floor ${row + 1}, tile ${col + 1}, ${label}`}
                        onClick={() => act('step', { sessionId: round.sessionId, row, col })}
                        className={`grid h-10 place-items-center rounded-lg border transition motion-safe:enabled:active:scale-95 ${trap ? picked ? 'border-rose-300 bg-rose-600/35 text-rose-200 motion-safe:animate-impact-shake' : 'border-rose-500/20 bg-rose-950/40 text-rose-400/55' : picked ? 'border-emerald-300/60 bg-emerald-400/20 text-emerald-200 motion-safe:animate-bam-slam' : available ? 'border-amber-300/35 bg-amber-500/15 text-amber-200 enabled:hover:bg-amber-400/35' : 'border-slate-700/80 bg-slate-900 text-slate-700'}`}>
                        {trap ? <Flame size={19} /> : picked ? <ShieldCheck size={20} /> : <span aria-hidden="true" className="size-2 rotate-45 rounded-[2px] border border-current" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <p className="pt-2 text-center text-sm font-bold text-amber-100" role="status">
            {restoring ? 'Checking for an active climb…' : round?.exploded ? 'Trap sprung · round lost'
              : round?.payout ? `Cashed out +${number.format(round.payout)} coins`
                : inRound ? `Next floor · ${round.nextMultiplier.toFixed(2)}x` : 'Start at the bottom floor'}
          </p>
        </div>
        <div className={`${STAGE} space-y-3`}>
          <Choices label="Difficulty" options={TOWER_DIFFICULTIES} value={difficulty} onChange={value => { setDifficulty(value); setRound(null); }} disabled={inRound || locked} />
          <QuickBetBar value={bet} onChange={setBet} balance={user?.balance} min={1} lastBet={lastBet} disabled={inRound || locked} compact />
          {inRound ? (
            <button type="button" disabled={locked || round.currentRow === 0} onClick={() => act('cashout', { sessionId: round.sessionId })}
              className="w-full rounded-xl bg-emerald-300 px-3 py-3 font-black text-emerald-950 shadow-[0_0_24px_#6ee7b74d] disabled:opacity-50">
              CASH OUT <span className="block text-sm tabular-nums">{round.currentMultiplier.toFixed(2)}x → +{number.format(round.potentialReward)} coins</span>
            </button>
          ) : (
            <button type="button" className={BUTTON} aria-label="Start climb" title="Start climb" disabled={locked || !isValidBet(bet, user?.balance)}
              onClick={() => act('start', { betAmount: Number(bet), difficulty })}>
              {busy ? <LoaderCircle className="mx-auto size-6 motion-safe:animate-spin" /> : <DragonTowerIcon className="mx-auto size-6" />}
            </button>
          )}
          {error && <div className="flex items-center justify-between gap-2 text-sm text-rose-200">
            <p role="alert">{error}</p>
            <button type="button" className={`${PILL} ${UNSELECTED}`} aria-label="Retry loading tower" title="Retry" onClick={() => setReload(value => value + 1)}><RotateCcw size={17} /></button>
          </div>}
        </div>
      </div>
    </div>
  );
}

const ROULETTE_COLORS = [
  { value: 'red', label: 'Red 2x', dot: 'bg-rose-400' },
  { value: 'black', label: 'Black 2x', dot: 'bg-slate-500' },
  { value: 'green', label: 'Green 14x', dot: 'bg-emerald-400' },
];
const POCKET = 360 / 37;
const WHEEL = `conic-gradient(${Array.from({ length: 37 }, (_, i) => {
  const color = i === 0 ? '#059669' : i % 2 ? '#be123c' : '#1e293b';
  return `${color} ${i * POCKET}deg ${(i + 1) * POCKET - 0.6}deg, #64748b ${(i + 1) * POCKET - 0.6}deg ${(i + 1) * POCKET}deg`;
}).join(',')})`;
const WHEEL_TICKS = [45, 93, 147, 209, 281, 365, 462, 575, 707, 862, 1044, 1256, 1491, 1720];

function Roulette({ active, post }) {
  const [color, setColor] = useState('red');
  const [history, setHistory] = useState([]);
  const wheel = useRef(null);
  const rotation = useRef(0);

  const round = useRounds({
    active,
    endpoint: 'roulette',
    post,
    repeatable: true,
    async present(data) {
      const side = data.result;
      const pocket = side === 'green' ? 0 : 2 * Math.floor(Math.random() * 18) + (side === 'red' ? 1 : 2);
      const start = rotation.current % 360;
      const end = 4 * 360 + 360 - (pocket + 0.5) * POCKET;
      rotation.current = end;
      await transformTo(wheel.current, `rotate(${start}deg)`, `rotate(${end}deg)`, 1780, 'cubic-bezier(0.13,0.65,0.17,1)', WHEEL_TICKS);
      setHistory((previous) => [side, ...previous].slice(0, 12));
    },
  });

  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event, { color })}>
      <GameTitle title="Roulette">Pick the color where the wheel will stop.</GameTitle>
      <div className={`${STAGE} relative grid place-items-center gap-4`}>
        <div className="relative my-2">
          <div aria-hidden="true" className="absolute -top-1 left-1/2 z-10 -translate-x-1/2 border-x-[10px] border-t-[16px] border-x-transparent border-t-amber-200" />
          <div
            ref={wheel}
            aria-hidden="true"
            className="grid h-44 w-44 place-items-center rounded-full border-[6px] border-amber-200/50 shadow-[0_0_30px_#f59e0b26] sm:h-52 sm:w-52"
            style={{ background: WHEEL }}
          >
            <div className="grid h-10 w-10 place-items-center rounded-full border border-amber-200/55 bg-slate-950">
              <CircleDot size={22} className="text-amber-100" />
            </div>
          </div>
        </div>
        <div className="flex min-h-3 flex-wrap items-center justify-center gap-2" aria-label="Recent roulette results">
          {history.map((side, index) => (
            <span key={index} role="img" aria-label={side} title={side} className={`h-2.5 w-2.5 rounded-full ${ROULETTE_COLORS.find(({ value }) => value === side)?.dot}`} />
          ))}
        </div>
        <RoundResult result={round.result} detail={round.result?.result.toUpperCase()} />
      </div>
      <Wager round={round} icon={CircleDot} button="Spin roulette" pendingLabel="Spinning…">
        <Choices label="Roulette color" options={ROULETTE_COLORS.map((option) => ({
          ...option,
          label: <span className="inline-flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${option.dot}`} />{option.label}</span>,
        }))} value={color} onChange={setColor} disabled={round.busy} />
      </Wager>
    </form>
  );
}

const SLOT_ART = ['🍒', '⭐', '7️⃣', '💎', '🔔', '👑', '🍀', '🪙', '🌈', '🔥'];
const SLOT_FALLBACKS = { '🍋': 'Lemon', '🍉': 'Melon', '🍇': 'Grape', '🥝': 'Kiwi', '🎰': 'Slots', '🍓': 'Berry', '🍊': 'Orange', '🛎️': 'Service bell' };

function ReelSymbol({ value }) {
  const fallback = SLOT_FALLBACKS[value];
  return (
    <div className="relative h-full">
      <SlotVectorSymbol value={value} />
      {fallback && (
        <div className="absolute inset-px grid place-content-center gap-1 rounded-[21px] bg-slate-800 text-center">
          <span aria-hidden="true" className="text-3xl">{value}</span>
          <span className="text-[10px] font-bold text-slate-200">{fallback}</span>
        </div>
      )}
    </div>
  );
}

function SlotReel({ tape, delay, animate }) {
  const reel = useRef(null);
  const end = `translate3d(0, -${(tape.length - 1) * 100}%, 0)`;

  useEffect(() => {
    if (!animate || !reel.current?.animate) return;
    const spin = reel.current.animate(
      [{ transform: 'translate3d(0, 0, 0)' }, { transform: end }],
      { duration: 610, delay, fill: 'backwards', easing: 'cubic-bezier(0.12,0.65,0.24,1)' },
    );
    return () => spin.cancel();
  }, [animate, delay, end]);

  return (
    <div className="h-24 w-20 overflow-hidden rounded-[22px] sm:h-28 sm:w-24">
      <div ref={reel} className="h-full" style={{ transform: end }}>
        {tape.map((symbol, index) => (
          <div key={index} className="h-full" aria-hidden={index !== tape.length - 1}>
            <ReelSymbol value={symbol} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Slots({ active, post }) {
  const [spin, setSpin] = useState({ id: 0, animate: false, reels: [['❔'], ['❔'], ['❔']] });
  const round = useRounds({
    active,
    endpoint: 'slots',
    post,
    repeatable: true,
    async present(data) {
      const animate = motionAllowed();
      setSpin((previous) => ({
        id: previous.id + 1,
        animate,
        reels: data.reel.map((value, i) => animate ? [
          previous.reels[i].at(-1),
          ...Array.from({ length: 7 }, () => SLOT_ART[Math.floor(Math.random() * SLOT_ART.length)]),
          value,
        ] : [value]),
      }));
      if (animate) await new Promise((resolve) => setTimeout(resolve, 960));
    },
  });

  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event)}>
      <GameTitle title="Slots">Spin three reels to land a paying combination.</GameTitle>
      <div className={`${STAGE} grid justify-items-center gap-5`}>
        <div className="flex gap-2 sm:gap-4">
          {spin.reels.map((tape, i) => <SlotReel key={`${spin.id}-${i}`} tape={tape} delay={i * 160} animate={spin.animate} />)}
        </div>
        <RoundResult result={round.result} detail={round.result?.combo} />
      </div>
      <Wager round={round} icon={Layers} button="Spin slots" pendingLabel="Spinning…" />
    </form>
  );
}

const COIN_SIDES = [{ value: 'heads', label: 'Heads' }, { value: 'tails', label: 'Tails' }];

function CoinFlip({ active, post }) {
  const [guess, setGuess] = useState('heads');
  const [streak, setStreak] = useState(0);
  const coin = useRef(null);
  const rotation = useRef(0);

  const round = useRounds({
    active,
    endpoint: 'coin-flip',
    post,
    repeatable: true,
    async present(data) {
      const start = rotation.current % 360;
      const end = 4 * 360 + (data.result === 'tails' ? 180 : 0);
      rotation.current = end;
      await transformTo(coin.current, `rotateY(${start}deg)`, `rotateY(${end}deg)`, 780, 'cubic-bezier(0.18,0.8,0.24,1)');
      setStreak((previous) => data.win ? previous + 1 : 0);
    },
  });

  const face = 'absolute inset-0 grid place-items-center rounded-full border-4 text-4xl font-black [backface-visibility:hidden]';

  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event, { guess })}>
      <GameTitle title="Coin Flip">Call heads or tails for a 2x payout.</GameTitle>
      <div className={`${STAGE} grid justify-items-center gap-4`}>
        <div className="my-2 [perspective:720px]" aria-hidden="true">
          <div ref={coin} className="relative h-28 w-28 [transform-style:preserve-3d]">
            <div className={`${face} border-yellow-200 bg-gradient-to-br from-amber-100 via-amber-400 to-amber-600 text-amber-950`}>H</div>
            <div className={`${face} border-amber-200 bg-gradient-to-br from-yellow-100 via-yellow-400 to-amber-700 text-amber-950 [transform:rotateY(180deg)]`}>T</div>
          </div>
        </div>
        {streak > 0 && <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-xs font-bold text-amber-100">{streak} win streak</span>}
        <RoundResult result={round.result} detail={round.result?.result.toUpperCase()} />
      </div>
      <Wager round={round} icon={Coins} button="Flip coin" pendingLabel="Flipping…">
        <Choices label="Coin side" options={COIN_SIDES} value={guess} onChange={setGuess} disabled={round.busy} />
      </Wager>
    </form>
  );
}


const DIRECTIONS = [{ value: 'higher', label: 'Higher' }, { value: 'lower', label: 'Lower' }];
const RANKS = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

function HigherLower({ active, post }) {
  const [guess, setGuess] = useState('higher');
  const round = useRounds({ active, endpoint: 'higher-lower', post, present: () => soundEngine.cardSnap() });
  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event, { guess })}>
      <GameTitle title="Higher / Lower">Call the direction of the next card. Ace is low.</GameTitle>
      <div className={`${STAGE} space-y-4`}>
        <div className="flex items-start justify-center gap-8">
          {['current', 'next'].map((side, index) => {
            const rank = round.result?.[side];
            return (
              <div key={side} className="grid justify-items-center gap-2 text-sm font-semibold text-slate-300">
                {rank ? <PlayingCard rank={RANKS[rank] ?? rank} delay={index * 110} /> : <PlayingCard hidden />}
                {side === 'current' ? 'First card' : 'Next card'}
              </div>
            );
          })}
        </div>
        <RoundResult result={round.result} />
      </div>
      <Wager round={round} icon={ArrowDownUp} button="Reveal cards" pendingLabel="Dealing…">
        <Choices label="Card direction" options={DIRECTIONS} value={guess} onChange={setGuess} disabled={round.busy} />
      </Wager>
    </form>
  );
}

const DICE_PIPS = [
  [],
  [[24, 24]],
  [[13, 13], [35, 35]],
  [[13, 13], [24, 24], [35, 35]],
  [[13, 13], [35, 13], [13, 35], [35, 35]],
  [[13, 13], [35, 13], [24, 24], [13, 35], [35, 35]],
  [[13, 13], [35, 13], [13, 24], [35, 24], [13, 35], [35, 35]],
];

function Die({ face, delay }) {
  return (
    <svg
      viewBox="0 0 48 48"
      role="img"
      aria-label={face ? `Die showing ${face}` : 'Unrolled die'}
      className={`h-[4.5rem] w-[4.5rem] drop-shadow-lg ${face ? 'animate-bam-slam' : ''}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <rect x="2" y="2" width="44" height="44" rx="9" fill={face ? '#f0f9ff' : '#17243a'} stroke={face ? '#bae6fd' : '#52637a'} strokeWidth="2" />
      {DICE_PIPS[face ?? 0].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.1" fill="#13243a" />)}
      {!face && <text x="24" y="30" textAnchor="middle" fill="#cbd5e1" fontSize="18" fontWeight="bold">?</text>}
    </svg>
  );
}

const DICE_ODDS = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const DICE_TARGETS = Array.from({ length: 11 }, (_, i) => {
  const value = i + 2;
  const multiplier = 36 * 0.86 / (6 - Math.abs(7 - value));
  return {
    value,
    label: (
      <span className="grid min-w-9 text-center">
        <span>{value}</span>
        <span className="text-[11px] font-semibold opacity-85">{DICE_ODDS.format(multiplier)}x</span>
      </span>
    ),
  };
});

function DiceDuel({ active, post }) {
  const [target, setTarget] = useState(7);
  const round = useRounds({ active, endpoint: 'dice-duel', post, present: () => soundEngine.slam() });

  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event, { target })}>
      <GameTitle title="Dice Duel">Pick the exact total of two dice.</GameTitle>
      <div className={`${STAGE} space-y-4`}>
        <div key={round.result ? 'rolled' : 'unrolled'} className={`flex justify-center gap-4 ${round.result ? 'animate-impact-shake' : ''}`}>
          <Die face={round.result?.dice[0]} delay={0} />
          <Die face={round.result?.dice[1]} delay={80} />
        </div>
        <RoundResult result={round.result} detail={round.result && `Rolled ${round.result.sum} · Picked ${round.result.target}`} />
      </div>
      <Wager round={round} icon={Dices} button="Roll dice" pendingLabel="Rolling…">
        <Choices label="Dice total and base payout multiplier" options={DICE_TARGETS} value={target} onChange={setTarget} disabled={round.busy} />
        <p className="text-xs text-slate-400">Base multipliers before tax and boosts.</p>
      </Wager>
    </form>
  );
}

const RACERS = ['ByteJackal', 'TurboCrane', 'GlassRook', 'EchoLynx', 'VantaDice', 'NeonLatch'];
const RACER_CHOICES = RACERS.map((name) => ({ value: name, label: name }));

function BotRace({ active, post }) {
  const [racer, setRacer] = useState(RACERS[0]);
  const bars = useRef({});
  const round = useRounds({
    active,
    endpoint: 'bot-race',
    post,
    async present(data) {
      const firstPlaceScore = data.results[0].score;
      await Promise.all(data.results.map(({ name, score }) => transformTo(
        bars.current[name],
        'scaleX(0)',
        `scaleX(${score / firstPlaceScore})`,
        940 * score / firstPlaceScore,
        'cubic-bezier(0.13,0.65,0.17,1)',
      )));
    },
  });

  return (
    <form className="space-y-4" onSubmit={(event) => round.submit(event, { racer })}>
      <GameTitle title="Bot Race">Back one of six racers to win for 4.8x before tax and boosts.</GameTitle>
      <div className={`${STAGE} space-y-3`}>
        {RACERS.map((name) => {
          const entry = round.result?.results.find((result) => result.name === name);
          const isWinner = round.result?.winner === name;
          return (
            <div key={name}>
              <div className="mb-1 flex justify-between gap-2 text-xs">
                <span className={name === racer ? 'font-bold text-cyan-100' : 'text-slate-300'}>
                  {name}{name === racer && ' · Pick'}
                </span>
                {entry && <span className={isWinner ? 'font-bold text-emerald-200' : 'text-slate-300'}>{isWinner ? 'Winner · ' : ''}{Math.round(entry.score)}</span>}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                <div
                  ref={(element) => { bars.current[name] = element; }}
                  className={`h-full origin-left rounded-full ${name === racer ? 'bg-cyan-300' : 'bg-slate-400'}`}
                  style={{ transform: 'scaleX(0)' }}
                />
              </div>
            </div>
          );
        })}
        <RoundResult result={round.result} detail={round.result && `${round.result.winner} wins`} />
      </div>
      <Wager round={round} icon={Flag} button="Start race" pendingLabel="Racing…">
        <Choices label="Racer" options={RACER_CHOICES} value={racer} onChange={setRacer} disabled={round.busy} />
      </Wager>
    </form>
  );
}
