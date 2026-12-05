import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChartNoAxesCombined, Coins, Crown, Gamepad2, MessageCircleHeart, Scissors, TrendingUp } from 'lucide-react';
import { API_BASE } from '../../api';
import {
  DragonTowerIcon, HeraldicCardCrest, MemberStockVaultIcon, MineBombIcon, MineGemIcon,
  NonogramGridIcon, PlinkoIcon, QueensCrownIcon, TangoIcon, ZipPathIcon,
} from '../../components/SvgSymbols';
import { PageFrame } from '../../components/ui/page';
import { useAuth } from '../../context/AuthContext';
import soundEngine from '../../utils/soundEngine';

const titles = [
  'The Arena', 'Group Reactions & Live Markets', 'Instant Stock Trading', 'Claim Your Free Starter Member Stock Pack!',
];

const arena = [
  ['Crash', ChartNoAxesCombined, 'Cash out while the multiplier is still climbing.'],
  ['Plinko', PlinkoIcon, 'Drop a chip and watch it take a new path through the pegs.'],
  ['Dragon Tower', DragonTowerIcon, 'Pick a door on each floor. One hides a trap.'],
  ['Mines', MineGemIcon, 'Pick a tile. Each gem raises the payout you can take.'],
  ['Visual Puzzles', QueensCrownIcon, 'Place a queen in every row, column, and color region, without touching another queen.'],
];

const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-amber-200/50 bg-amber-300 px-4 py-2 text-sm font-black text-[#231806] transition-colors hover:bg-amber-200 disabled:opacity-60';
const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm font-bold text-white transition-colors hover:bg-white/15 disabled:opacity-60';
const panel = 'rounded-xl border border-white/10 bg-black/25 p-4 sm:p-5';
const coinText = amount => Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 });

function CrashPreview() {
  const [ticks, setTicks] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cashout, setCashout] = useState(null);
  const crashed = ticks >= 12;
  const running = playing && !crashed;
  const multiplier = (1 + ticks * 0.17).toFixed(2);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setTicks(value => Math.min(value + 1, 12)), 280);
    return () => clearInterval(timer);
  }, [running]);

  function play() {
    if (running) {
      setCashout(multiplier);
      setPlaying(false);
    } else {
      setCashout(null);
      setTicks(0);
      setPlaying(true);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-3xl font-black tabular-nums text-rose-200" aria-hidden="true">{multiplier}×</span>
        <button type="button" className={secondary} onClick={play}>{running ? 'Cash out' : 'Start demo'}</button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full bg-rose-300 motion-safe:transition-[width]" style={{ width: ticks / 12 * 100 + '%' }} />
      </div>
      <p role="status" className="text-sm text-white/75">{crashed ? 'Round crashed.' : running ? 'Multiplier climbing.' : cashout ? 'Cashed out at ' + cashout + '×.' : 'Ready for a practice round.'}</p>
    </div>
  );
}

function PlinkoPreview() {
  const [path, setPath] = useState([]);
  const rewards = ['5.6×', '1.37×', '0.5×', '1.37×', '5.6×'];
  const positions = [0, 1, 2, 3, 4];
  const bucket = path.at(-1);

  return (
    <div className="space-y-2">
      <div className="grid justify-center gap-1.5 py-1.5" aria-hidden="true">
        {positions.map(row => (
          <div key={row} className="flex justify-center gap-3">
            {positions.slice(0, row + 1).map(peg => (
              <span key={peg} className={'size-2 rounded-full ' + (path[row] === peg ? 'bg-amber-200 ring-2 ring-amber-300/30' : 'bg-fuchsia-200/25')} />
            ))}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1 text-center text-xs font-bold" aria-hidden="true">
        {positions.map(position => (
          <span key={position} className={'rounded border p-1.5 ' + (bucket === position ? 'border-amber-200 bg-amber-300/25 text-amber-100' : 'border-white/10 bg-black/40 text-white/65')}>{rewards[position]}</span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={secondary} onClick={() => {
          const pegs = [0];
          for (let row = 1; row <= 4; row += 1) {
            pegs.push(pegs[row - 1] + (Math.random() < 0.5 ? 0 : 1));
          }
          setPath(pegs);
        }}>Drop practice chip</button>
        <span role="status" className="text-sm text-white/75">{bucket != null && 'Chip landed at ' + rewards[bucket] + '.'}</span>
      </div>
    </div>
  );
}

function PickPreview({ tower }) {
  const [picks, setPicks] = useState([]);
  const [trap, setTrap] = useState(null);
  const [cashed, setCashed] = useState(false);
  const ended = trap != null || cashed || picks.length === 3;
  const safePicks = picks.length === 1 ? '1 safe pick.' : picks.length + ' safe picks.';

  function pick(index) {
    if (ended || picks.includes(index)) return;
    const trapTile = tower ? index % 3 === [1, 0, 2][picks.length] : index === 4;
    if (trapTile) setTrap(index);
    else setPicks(previous => [...previous, index]);
  }

  function reset() {
    setPicks([]);
    setTrap(null);
    setCashed(false);
  }

  return (
    <div className="space-y-3">
      <div className="grid max-w-44 grid-cols-3 gap-1">
        {Array.from({ length: 9 }, (_, index) => {
          const safe = picks.includes(index);
          const stepped = trap === index;
          return (
            <button
              key={index}
              type="button"
              disabled={ended || safe || (tower && Math.floor(index / 3) !== 2 - picks.length)}
              onClick={() => pick(index)}
              aria-label={(tower ? 'Door ' : 'Tile ') + (index + 1) + (stepped ? ', trap' : safe ? ', safe' : '')}
              className="grid aspect-square place-items-center rounded border border-white/20 bg-white/10 text-sm hover:border-amber-200/60 disabled:opacity-65"
            >
              {stepped ? <MineBombIcon /> : safe ? <MineGemIcon /> : index + 1}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={secondary} disabled={!ended && picks.length === 0} onClick={ended ? reset : () => setCashed(true)}>
          {ended ? 'Reset demo' : 'Cash out'}
        </button>
        <span role="status" className="text-sm text-white/75">
          {trap != null ? 'Trap hit.' : cashed || picks.length === 3 ? 'Cashed out.' : picks.length > 0 ? safePicks : tower ? 'Start on the bottom floor.' : 'Choose a tile.'}
        </span>
      </div>
    </div>
  );
}

function PuzzlePreview() {
  const [choice, setChoice] = useState(null);
  const queens = [1, 3, 0, 2];
  const solved = choice === queens[3];
  const regionColors = ['bg-pink-400/15', 'bg-emerald-400/15', 'bg-indigo-400/20', 'bg-amber-400/15'];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {[[QueensCrownIcon, 'Queens'], [NonogramGridIcon, 'Nonogram'], [TangoIcon, 'Tango'], [ZipPathIcon, 'Zip']].map(([Icon, name]) => (
          <span key={name} className="flex items-center gap-1 text-xs font-semibold text-white/75"><Icon className="size-6" />{name}</span>
        ))}
      </div>
      <div className="grid max-w-44 grid-cols-4 gap-1" role="group" aria-label="Practice Queens board">
        {queens.flatMap((queen, row) => queens.map((_, column) => {
          const chosen = row === 3 && choice === column;
          const occupied = row === 3 ? chosen : queen === column;
          return (
            <button
              key={row + '-' + column}
              type="button"
              disabled={row !== 3}
              aria-pressed={row === 3 ? chosen : undefined}
              aria-label={'Row ' + (row + 1) + ', column ' + (column + 1) + (occupied ? ', queen' : '')}
              onClick={() => setChoice(chosen ? null : column)}
              className={'grid aspect-square place-items-center rounded border border-white/15 enabled:hover:border-amber-100 ' + regionColors[row]}
            >
              {occupied && <QueensCrownIcon className="size-7" />}
            </button>
          );
        }))}
      </div>
      <p role="status" className="text-sm text-white/75">
        {solved ? 'Solved. Every row, column, and region has one queen.' : choice != null ? 'That column already has a queen. Try another square.' : 'Place the last queen in the gold region.'}
      </p>
    </>
  );
}

function ArenaPreview() {
  const [selected, setSelected] = useState(0);
  const [name, Icon, hint] = arena[selected];

  return (
    <div className="space-y-3">
      <p className="text-sm text-white/75">Choose a game to try a practice round without spending coins.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Practice games">
        {arena.map(([label, Badge], index) => (
          <button key={label} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)} className={secondary + ' aria-pressed:border-amber-300/65 aria-pressed:text-amber-100'}>
            <Badge className="size-5" aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      <div className={panel + ' space-y-3'}>
        <div className="flex items-center gap-3">
          <Icon className="size-10 shrink-0 text-amber-200" aria-hidden="true" />
          <div>
            <h2 className="font-black">{name}</h2>
            <p className="text-sm text-white/75">{hint}</p>
          </div>
        </div>
        {selected === 0 && <CrashPreview />}
        {selected === 1 && <PlinkoPreview />}
        {selected === 2 && <PickPreview key="tower" tower />}
        {selected === 3 && <PickPreview key="mines" />}
        {selected === 4 && <PuzzlePreview />}
      </div>
    </div>
  );
}

function ReactionPreview() {
  const [reacted, setReacted] = useState(false);

  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-white/80">Reactions in the WhatsApp group determine the daily standings. Top-ranked linked players earn coins when the day closes at midnight in Cairo.</p>
      <div className={panel + ' flex flex-wrap items-center justify-between gap-3'}>
        <div className="flex items-center gap-3">
          <Crown className="size-7 text-amber-200" aria-hidden="true" />
          <div>
            <p className="font-bold">Practice Reaction Crown</p>
            <p role="status" className="text-sm text-white/75">{reacted ? 'Sam takes the lead with 13 reactions.' : 'Noor and Sam are tied at 12 reactions.'}</p>
          </div>
        </div>
        <button type="button" aria-pressed={reacted} onClick={() => setReacted(value => !value)} className={secondary}>
          <MessageCircleHeart size={16} aria-hidden="true" />{reacted ? 'Undo reaction' : 'React to Sam'}
        </button>
      </div>
      <p className="text-sm leading-6 text-white/75">Pick a winner in Daily Group Markets when a market opens. With stock momentum enabled, daily reaction results can also move linked Member Stock prices.</p>
    </div>
  );
}

function StockPreview() {
  const [quantity, setQuantity] = useState(0);

  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-white/80">Trade 28 unique Member Stocks in the Market. Eligible holdings can earn dividends you claim from your portfolio.</p>
      <div className={panel + ' flex flex-wrap items-center justify-between gap-3'}>
        <div className="flex items-center gap-3">
          <TrendingUp className="size-7 text-emerald-200" aria-hidden="true" />
          <div>
            <p className="font-bold">Practice portfolio</p>
            <p role="status" className="text-sm text-white/75">{quantity === 1 ? '1 share held · 150 demo coins' : '0 shares held · 250 demo coins'}</p>
          </div>
        </div>
        <button type="button" onClick={() => setQuantity(value => 1 - value)} className={secondary}>
          {quantity ? 'Sell 1 share' : 'Buy 1 share'} · 100
        </button>
      </div>
      <p className="text-sm leading-6 text-white/75">Open packs in the Economy Hub for Member Cards and a chance at live shares. The Member Stock Vault guarantees stock drops.</p>
    </div>
  );
}

function FoilPack({ open, busy }) {
  const start = useRef(null);
  const skipClick = useRef(false);
  const [pull, setPull] = useState(0);

  return (
    <button
      type="button"
      aria-label="Rip open starter pack"
      disabled={busy}
      className="group mx-auto block w-full max-w-52 touch-none select-none rounded-xl border border-amber-200/60 bg-[repeating-linear-gradient(135deg,#2b1630_0%,#44224a_18%,#32434a_36%,#502034_56%,#33243e_78%)] p-2 text-amber-100 shadow-[0_8px_0_#0b0d0a] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200 disabled:opacity-70"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        skipClick.current = false;
        start.current = event.clientX;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (event.isPrimary && start.current != null) setPull(event.clientX - start.current);
      }}
      onPointerUp={event => {
        if (!event.isPrimary || start.current == null) return;
        const distance = Math.abs(event.clientX - start.current);
        skipClick.current = distance > 8;
        start.current = null;
        setPull(0);
        if (distance >= 42) open();
      }}
      onPointerCancel={() => {
        start.current = null;
        setPull(0);
      }}
      onClick={event => {
        if (!skipClick.current || event.detail === 0) open();
        skipClick.current = false;
      }}
    >
      <span
        className="flex items-center justify-between rounded-t-md border-b-2 border-dashed border-amber-100/60 bg-amber-100/15 px-2 py-1 text-xs font-bold motion-safe:transition-transform"
        style={{ transform: 'translateX(' + Math.max(-36, Math.min(pull, 36)) + 'px)' }}
      >
        <Scissors size={14} aria-hidden="true" />{busy ? 'Opening…' : 'Drag or tap to rip'}<ArrowRight size={14} aria-hidden="true" />
      </span>
      <span className="grid justify-items-center gap-1.5 rounded-b-md border border-amber-100/35 bg-black/30 px-3 py-4">
        <MemberStockVaultIcon className="size-20 group-hover:brightness-125" />
        <span className="font-black leading-tight">Starter Member<br />Stock Pack</span>
      </span>
    </button>
  );
}

function PackRewards({ receipt }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2" role="status">
      {receipt.stockDrops.map(stock => (
        <div key={stock.symbol} className="flex items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-400/10 p-3">
          <MemberStockVaultIcon className="size-11 shrink-0" />
          <div>
            <p className="text-sm font-bold text-emerald-100">{stock.name}</p>
            <p className="text-xs text-white/75">{stock.shares} live share · {stock.symbol}</p>
            <p className="text-xs text-white/75">{coinText(stock.currentPrice)} coins per share at reveal</p>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3 rounded-lg border border-amber-300/30 bg-amber-400/10 p-3 text-amber-100">
        <Coins className="size-7" aria-hidden="true" />
        <span className="font-black">+{coinText(receipt.bonusCoins)} bonus coins</span>
      </div>
      {receipt.pulls.map((card, index) => (
        <div key={index} className="flex items-center gap-2 rounded-lg border border-fuchsia-300/25 bg-fuchsia-400/10 p-3">
          <HeraldicCardCrest tier={card.tier} className="size-11 shrink-0" />
          <div>
            <p className="text-sm font-bold text-fuchsia-100">{card.name}</p>
            <p className="text-xs text-white/75">Member Card · Tier {card.tier}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Onboarding() {
  const { token, user, syncBalance, refreshUser, markOnboardingCompleted } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const heading = useRef(null);
  const claimed = user?.starterPackClaimed === true || receipt != null;

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  useEffect(() => {
    if (receipt) heading.current?.focus();
  }, [receipt]);

  function playAudio(cue) {
    try {
      cue();
    } catch {
      // Audio failure cannot interrupt a claim.
    }
  }

  async function openPack() {
    if (!token || claimed || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    playAudio(soundEngine.cardSnap);

    try {
      const response = await fetch(API_BASE + '/api/economy/starter-pack', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      });
      const data = await response.json().catch(() => null);
      if (response.status === 409 && data?.code === 'STARTER_PACK_ALREADY_CLAIMED') {
        syncBalance(null, { starterPackClaimed: true });
        void refreshUser({ silent: true });
        return;
      }
      if (!response.ok || data?.pulls?.length !== 2 || data?.stockDrops?.length !== 1) {
        throw new Error(data?.message || 'Could not open your starter pack. Try again.');
      }
      syncBalance(data.balance, { starterPackClaimed: true });
      setReceipt(data);
      playAudio(() => soundEngine.win(true));
    } catch (failure) {
      setError(failure.message || 'Could not open your starter pack. Try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function finish(to) {
    if (!claimed || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (user?.onboardingCompleted === true || await markOnboardingCompleted()) {
        navigate(to, { replace: true });
      }
    } catch (failure) {
      setError(failure.message || 'Could not complete onboarding. Try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(ellipse_at_top,#263830_0%,#121e18_45%,#0a110e_85%)]">
      <div className="mx-auto max-w-2xl py-5 sm:py-9">
        <div className="rounded-2xl border border-amber-100/25 bg-[#101916] p-4 shadow-[0_8px_0_#070b09] sm:p-7">
          <div className="mb-5">
            <p className="text-xs font-bold text-amber-100">Step {step + 1} of {titles.length}</p>
            <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden="true">
              {titles.map((title, index) => <span key={title} className={'h-1.5 rounded ' + (index <= step ? 'bg-amber-300' : 'bg-white/10')} />)}
            </div>
          </div>
          <h1 ref={heading} tabIndex={-1} className="mb-4 text-3xl font-black leading-tight tracking-tight outline-none sm:text-4xl">{titles[step]}</h1>
          {step === 0 && <ArenaPreview />}
          {step === 1 && <ReactionPreview />}
          {step === 2 && <StockPreview />}
          {step === 3 && (
            <div className="space-y-4">
              {!claimed && (
                <>
                  <p className="text-sm text-white/80">Your pack contains 1 live Member Stock share, 2 Member Cards, and 250 bonus coins.</p>
                  <FoilPack open={openPack} busy={busy} />
                </>
              )}
              {receipt && <PackRewards receipt={receipt} />}
              {claimed && !receipt && <p role="status" className="text-sm text-emerald-100">Your starter pack has already been claimed. Your stock and cards are in your account.</p>}
              {error && <p role="alert" className="rounded-lg border border-rose-300/30 bg-rose-500/10 p-3 text-sm text-rose-100">{error}</p>}
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
            <button type="button" onClick={() => setStep(value => value - 1)} className={secondary} disabled={step === 0 || busy}>
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </button>
            {step < titles.length - 1 ? (
              <button type="button" onClick={() => setStep(value => value + 1)} className={primary}>
                Next <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : claimed && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => finish('/dashboard')} disabled={busy} className={secondary}>Dashboard</button>
                <button type="button" onClick={() => finish('/games')} disabled={busy} className={primary}>
                  <Gamepad2 size={17} aria-hidden="true" /> {busy ? 'Finishing…' : 'Play now'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
