import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { motion, useAnimationControls, useReducedMotion } from 'framer-motion';
import { BadgeDollarSign, Banknote, Building2, Hammer, Landmark, Layers, RotateCcw, Scissors, Swords, Trophy, X } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import RollingBalance from '../../components/RollingBalance';
import { HeraldicCardCrest, MemberStockVaultIcon } from '../../components/SvgSymbols';
import { ActionButton, PageFrame, PageHero, SectionHeader, StatCard } from '../../components/ui/page';
import soundEngine from '../../utils/soundEngine';

const ECONOMY_TABS = [
  ['cards', 'Cards & Packs'],
  ['raids', 'Raids & Guilds'],
  ['auctions', 'Auctions & Staking'],
];
const formatCoins = value => Number(value || 0).toLocaleString();

const rarityTone = {
  common: 'from-slate-500 via-slate-300 to-slate-700',
  uncommon: 'from-emerald-500 via-lime-200 to-emerald-900',
  rare: 'from-sky-500 via-cyan-200 to-blue-900',
  epic: 'from-fuchsia-500 via-violet-200 to-indigo-950',
  legendary: 'from-amber-400 via-orange-200 to-yellow-900',
  mythic: 'from-rose-500 via-white to-cyan-400',
  anomaly: 'from-black via-red-400 to-white'
};

const rarityPalette = {
  common: ['#94a3b8', '#334155', '#020617'],
  uncommon: ['#34d399', '#bef264', '#052e1a'],
  rare: ['#38bdf8', '#2563eb', '#020617'],
  epic: ['#e879f9', '#7c3aed', '#111827'],
  legendary: ['#facc15', '#f97316', '#120a02'],
  mythic: ['#fb7185', '#e0f2fe', '#1e1b4b'],
  anomaly: ['#020617', '#ef4444', '#f8fafc']
};

function CardArtSvg({ card }) {
  const [a, b, c] = rarityPalette[card.rarity] || rarityPalette.common;
  const initials = String(card.name || '?').slice(0, 2).toUpperCase();
  const seed = String(card.styleSeed || card.cardKey || card.name || '');
  const offset = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 90;
  const uid = String(card.cardKey || card.name || 'card').replace(/[^a-z0-9]/gi, '');
  const bgId = `card-bg-${uid}`;
  const haloId = `card-halo-${uid}`;
  return (
    <svg
      viewBox="0 0 420 420"
      role="img"
      aria-label={`${card.name} card art`}
      className="h-32 w-full rounded-[24px] border border-white/15 object-cover shadow-[0_0_45px_rgba(255,255,255,.18)]"
    >
      <defs>
        <linearGradient id={bgId} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="0.55" stopColor={b} />
          <stop offset="1" stopColor={c} />
        </linearGradient>
        <radialGradient id={haloId} cx="0.5" cy="0.32" r="0.65">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="420" height="420" rx="44" fill="#020617" />
      <rect x="20" y="20" width="380" height="380" rx="36" fill={`url(#${bgId})`} />
      <circle cx={150 + offset} cy="145" r="150" fill={`url(#${haloId})`} />
      <path d="M82 310c64-82 190-82 256 0v48H82z" fill="#020617" opacity="0.52" />
      <circle cx="210" cy="172" r="84" fill="#020617" opacity="0.58" />
      <circle cx="210" cy="172" r="62" fill="#fff" opacity="0.16" />
      <text x="210" y="196" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="70" fontWeight="900" fill="#fff">
        {initials}
      </text>
      <text x="60" y="78" fontFamily="Arial, Helvetica, sans-serif" fontSize="28" fontWeight="900" fill="#fff" opacity="0.88">
        {card.tier || ''}
      </text>
      <path d="M54 352h312" stroke="#fff" strokeOpacity="0.28" strokeWidth="10" strokeLinecap="round" />
      <path d="M72 86c58-34 122-42 192-24" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="10" strokeLinecap="round" />
    </svg>
  );
}

function CardFoil({ card, heraldic = false }) {
  const reduceMotion = useReducedMotion();
  const tone = rarityTone[card.rarity] || rarityTone.common;
  return (
    <motion.div
      whileHover={reduceMotion ? undefined : { y: -5, rotateX: 4, rotateY: -4 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className={`relative overflow-hidden rounded-[1.7rem] border border-white/20 bg-gradient-to-br ${tone} p-[1px] shadow-2xl`}
    >
      <div className="relative min-h-56 rounded-[1.65rem] p-4">
        <div className="absolute inset-0 opacity-40 mix-blend-screen bg-[radial-gradient(circle_at_20%_10%,white,transparent_20%),linear-gradient(115deg,transparent_20%,rgba(255,255,255,.28),transparent_45%)]" />
        <div className="relative">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-[0.3em] text-white/50">{card.rarity}</div>
              <h3 className="mt-2 text-2xl font-black capitalize">{card.name}</h3>
            </div>
            <div className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-bold">{card.tier}</div>
          </div>
          <div className="my-6 grid place-items-center">
            {heraldic ? (
              <HeraldicCardCrest tier={card.tier} className="size-28 drop-shadow-[0_0_18px_#ffffff65]" />
            ) : (
              <CardArtSvg card={card} />
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-2xl bg-black/35 p-2"><div className="text-white/45">LVL</div><b>{card.level}</b></div>
            <div className="rounded-2xl bg-black/35 p-2"><div className="text-white/45">PWR</div><b>{card.power}</b></div>
            <div className="rounded-2xl bg-black/35 p-2"><div className="text-white/45">COPY</div><b>{card.quantity}</b></div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function SystemPanel({ icon: Icon, title, description, children, tone = 'cyan' }) {
  const tones = {
    cyan: 'text-cyan-100 bg-cyan-300/10 border-cyan-200/20',
    amber: 'text-amber-100 bg-amber-300/10 border-amber-200/20',
    emerald: 'text-emerald-100 bg-emerald-300/10 border-emerald-200/20',
    rose: 'text-rose-100 bg-rose-300/10 border-rose-200/20',
  };
  return (
    <section className="glass-card p-5">
      <div className="mb-4 flex items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${tones[tone] || tones.cyan}`}>
          <Icon size={20} />
        </div>
        <div>
          <h2 className="text-xl font-black">{title}</h2>
          {description && <p className="mt-1 text-sm leading-6 text-white/55">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function BoardItem({ title, meta, action }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/20 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="font-semibold text-white">{title}</div>
        {meta && <div className="mt-1 text-sm text-white/65">{meta}</div>}
      </div>
      {action}
    </div>
  );
}

function CoinAction({ label, action, onSubmit, disabled, min = 1, initialAmount = '', variant }) {
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={event => {
        event.preventDefault();
        onSubmit(Number(new FormData(event.currentTarget).get('amount')));
      }}
    >
      <label className="min-w-28 flex-1 text-sm text-white/70">
        {label}
        <input name="amount" type="number" min={min} step="1" defaultValue={initialAmount} required disabled={disabled} className="input mt-1 px-3 py-2 text-white" />
      </label>
      <ActionButton type="submit" disabled={disabled} variant={variant}>{action}</ActionButton>
    </form>
  );
}

function PackReveal({ pack, onRip, onClose }) {
  const dialog = useRef(null);
  const gesture = useRef(null);
  const pending = useRef(false);
  const [ripping, setRipping] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [exposed, setExposed] = useState(1);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  async function rip() {
    if (pending.current || result) return;
    pending.current = true;
    setRipping(true);
    setError('');
    soundEngine.cardSnap();
    soundEngine.gemStep(4);
    try {
      await onRip(opened => {
        setResult(opened);
        soundEngine.win(opened.stockDrops.length > 0);
      });
    } catch (failure) {
      setError(failure.message);
    } finally {
      pending.current = false;
      setRipping(false);
    }
  }

  function advance(all = false) {
    const next = all ? result.pulls.length : Math.min(exposed + 1, result.pulls.length);
    if (next === exposed) return;
    soundEngine.cardSnap();
    soundEngine.gemStep(next);
    setExposed(next);
  }

  function handleCancel(event) {
    if (pending.current) event.preventDefault();
  }

  function handlePointerDown(event) {
    if (event.button !== 0 || pending.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id: event.pointerId, x: event.clientX };
  }

  function handlePointerMove(event) {
    if (!gesture.current || gesture.current.id !== event.pointerId) return;
    const distance = Math.abs(event.clientX - gesture.current.x);
    if (distance < event.currentTarget.clientWidth * 0.42) return;
    gesture.current = null;
    rip();
  }

  const allShown = Boolean(result && exposed >= result.pulls.length);
  const hasStockDrops = Boolean(result && result.stockDrops.length > 0);
  const hasBonusCoins = Boolean(result && result.bonusCoins > 0);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={handleCancel}
      aria-labelledby="pack-reveal-title"
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-4xl overflow-auto rounded-3xl border border-cyan-200/20 bg-slate-950 p-5 text-white backdrop:bg-black/80 sm:p-7"
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h2 id="pack-reveal-title" className="text-2xl font-black">{pack.label}</h2>
          <p className="text-sm text-white/65">{result ? `${result.pulls.length} cards added to your collection` : `${formatCoins(pack.cost)} coins`}</p>
        </div>
        <form method="dialog"><ActionButton aria-label="Close pack" title="Close" disabled={ripping}><X size={20} /></ActionButton></form>
      </div>
      {error && <p role="alert" className="mb-4 text-center text-sm text-rose-200">{error}</p>}
      {!result ? (
        <div className={`relative mx-auto max-w-64 overflow-hidden rounded-2xl border border-fuchsia-200/70 bg-[linear-gradient(120deg,#34124c,#bf78c7_18%,#542471_32%,#271339_56%,#9d56a3_81%,#311040)] px-3 pb-8 pt-4 text-center shadow-[0_0_38px_#c026d34a] ${ripping ? 'motion-safe:animate-impact-shake' : ''}`}>
          <button
            type="button"
            disabled={ripping}
            onClick={rip}
            aria-label={`Rip ${pack.label} for ${formatCoins(pack.cost)} coins`}
            onPointerDown={handlePointerDown}
            onLostPointerCapture={() => { gesture.current = null; }}
            onPointerMove={handlePointerMove}
            className="flex w-full touch-none items-center justify-center gap-2 rounded-lg border-y-2 border-dashed border-white bg-white/15 py-2 text-xs font-black tracking-wide text-white shadow-[0_0_16px_#f0abfc] enabled:hover:bg-white/35"
          >
            <Scissors size={16} /> {ripping ? 'Opening…' : 'Swipe or tap to rip'}
          </button>
          {pack.guaranteedStocks ? (
            <MemberStockVaultIcon className="mx-auto mt-7 size-28 drop-shadow-[0_0_18px_#f0abfc]" />
          ) : (
            <HeraldicCardCrest tier="S" className="mx-auto mt-7 size-28 drop-shadow-[0_0_18px_#f0abfc]" />
          )}
          <p className="mt-3 font-black uppercase tracking-widest">{pack.label}</p>
          {ripping && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-fuchsia-100/25 motion-safe:animate-pulse" />}
        </div>
      ) : (
        <div className="relative space-y-5" style={{ perspective: 900 }}>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-3xl motion-safe:animate-[pack-flash_460ms_ease-out_forwards]" />
          {hasStockDrops && (
            <section className="rounded-2xl border border-amber-300/65 bg-[linear-gradient(115deg,#301745,#733169,#3b2355)] p-4 text-amber-50 shadow-[0_0_30px_#d946ef50] motion-safe:animate-bam-slam">
              <h3 className="flex items-center gap-2 font-black tracking-wider"><MemberStockVaultIcon className="size-7" /> LIVE MEMBER STOCK DROP</h3>
              <ul className="mt-3 grid gap-2 sm:grid-cols-3">
                {result.stockDrops.map((drop, index) => (
                  <li key={`${drop.symbol}:${index}`} className="rounded-xl border border-amber-100/15 bg-black/30 p-2.5">
                    <strong>{drop.symbol}</strong>
                    <p className="text-sm">+{formatCoins(drop.shares)} shares · {formatCoins(drop.totalValue)} coins</p>
                    <p className="text-xs text-amber-100/80">{formatCoins(drop.currentPrice)} coins / share</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hasBonusCoins && <p role="status" className="text-center text-xl font-black text-amber-200">Jackpot · +{formatCoins(result.bonusCoins)} coins</p>}
          {!allShown ? (
            <div className="mx-auto max-w-64">
              <div className="relative">
                <div aria-hidden="true" className="absolute inset-1 translate-x-2 translate-y-1 rotate-3 rounded-3xl border border-fuchsia-300/35 bg-fuchsia-950" />
                <motion.button key={exposed} type="button" onClick={() => advance()} title="Reveal next card" aria-label={`Reveal next card, ${exposed} of ${result.pulls.length}`}
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.9, rotateY: -62 }}
                  animate={{ opacity: 1, scale: 1, rotateY: 0 }}
                  whileHover={reduceMotion ? undefined : { rotateX: 5, rotateY: 7 }}
                  className="relative block w-full rounded-3xl text-left">
                  <CardFoil card={result.pulls[exposed - 1]} heraldic />
                </motion.button>
              </div>
              <p className="mt-3 text-center text-sm text-white/80">{exposed} / {result.pulls.length} · Tap the card to reveal the next</p>
              <ActionButton onClick={() => advance(true)} className="mt-2 w-full"><span className="inline-flex items-center gap-2"><Layers size={16} /> Reveal All</span></ActionButton>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {result.pulls.map((card, index) => (
                <motion.div key={`${card.cardKey}:${index}`}
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.9, rotateY: -48 }}
                  animate={{ opacity: 1, scale: 1, rotateY: 0 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.28, delay: index * 0.055 }}>
                  <CardFoil card={card} heraldic />
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export default function EconomyHub() {
  const { token, user, syncBalance } = useAuth();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [activeTab, setActiveTab] = useState('cards');
  const [busy, setBusy] = useState('');
  const actionPending = useRef(false);
  const loadRequest = useRef(null);
  const [packReveal, setPackReveal] = useState(null);
  const [lastHit, setLastHit] = useState(null);
  const raidImpact = useAnimationControls();
  const reduceMotion = useReducedMotion();

  const cards = data?.cards || [];
  const packs = data?.meta?.packs || {};
  const vault = packs['stock-vault'];
  const balance = user?.balance ?? data?.balance ?? 0;
  const isStaff = ['admin', 'global-admin', 'game-master'].includes(user?.role);
  const pendingRaid = lastHit?.raid && !lastHit.raid.active ? lastHit.raid : null;
  const canCraft = cards.some(card => card.quantity >= 3);

  const load = useCallback(async () => {
    loadRequest.current?.abort();
    const request = new AbortController();
    loadRequest.current = request;
    setLoadError('');
    try {
      const res = await fetch(`${API_BASE}/api/economy`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: request.signal,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to load economy');
      if (!request.signal.aborted) setData(json);
    } catch (err) {
      if (!request.signal.aborted) setLoadError(err.message);
    }
  }, [token]);

  useEffect(() => {
    if (token) load();
    return () => loadRequest.current?.abort();
  }, [load, token]);

  const post = async (path, body = {}, onSuccess) => {
    if (actionPending.current) return;
    actionPending.current = true;
    loadRequest.current?.abort();
    setBusy(path);
    try {
      const res = await fetch(`${API_BASE}/api/economy${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Action failed');

      syncBalance(json.balance);
      if (path === '/raid/attack') {
        soundEngine.slam();
      } else if (json.reward > 0) {
        soundEngine.win();
      } else if (!json.pulls) {
        soundEngine.chip();
      }
      onSuccess?.(json);
      if (!json.pulls && path !== '/raid/attack') toast.success(json.message || 'Updated');
      await load();
      return json;
    } catch (err) {
      if (path === '/cards/open-pack') throw err;
      toast.error(err.message);
    } finally {
      actionPending.current = false;
      setBusy('');
    }
  };

  const startRaidAttack = amount => {
    post('/raid/attack', { amount }, json => {
      setLastHit(json);
      if (!reduceMotion) raidImpact.start({ x: [0, -8, 7, -4, 3, 0], transition: { duration: 0.32 } });
    });
  };

  const createGuild = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    post('/guilds', { name: form.get('name'), tag: form.get('tag') });
  };

  const joinGuild = event => {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('id')).trim();
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      toast.error('Enter the guild ID shared by a member.');
      return;
    }
    post(`/guilds/${id}/join`);
  };

  return (
    <PageFrame className="bg-[radial-gradient(circle_at_20%_0%,rgba(251,191,36,0.13),transparent_30%),radial-gradient(circle_at_80%_10%,rgba(34,211,238,0.12),transparent_32%),linear-gradient(180deg,#030712_0%,#09090b_55%,#020202_100%)]">
      <PageHero
        title="Economy hub"
        actions={(
          <>
            <StatCard label="League" value={data?.league || 'Bronze'} tone="text-amber-100" />
            <StatCard label="Balance" value={<RollingBalance value={balance} />} tone="text-cyan-100" />
          </>
        )}
      />

      <nav aria-label="Economy hub" className="glass-card mb-6 grid grid-cols-3 gap-1 p-1.5">
        {ECONOMY_TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`rounded-2xl px-2 py-2.5 text-sm font-semibold transition ${activeTab === id ? 'bg-cyan-300/15 text-cyan-100' : 'text-white/65 hover:bg-white/10 hover:text-white'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {loadError && (
        <div className="glass-card mb-4 flex flex-wrap items-center justify-between gap-3 p-4" role="status">
          <span>Could not load the latest economy data. {loadError}</span>
          <ActionButton disabled={!!busy} onClick={load} aria-label="Retry loading economy" title="Retry"><RotateCcw size={17} /></ActionButton>
        </div>
      )}
      {!data && !loadError && <p role="status" className="py-6 text-white/65">Loading economy…</p>}
      {data && activeTab !== 'cards' && (
        <div className="mb-3 flex justify-end">
          <ActionButton disabled={!!busy} onClick={load} aria-label="Refresh economy" title="Refresh"><RotateCcw size={17} /></ActionButton>
        </div>
      )}

      {data && activeTab === 'cards' && (
        <div className="space-y-6">
          <SystemPanel
            icon={Trophy}
            title="Pack shop"
            description={`Pack prices include the ${Math.round((data.meta?.taxRate ?? 0.03) * 100)}% economy tax.`}
            tone="amber"
          >
            {vault && (
              <button type="button" disabled={!!busy} onClick={() => setPackReveal({ ...vault, key: 'stock-vault' })}
                className="mb-4 flex w-full items-center gap-4 rounded-2xl border border-fuchsia-300/50 bg-[linear-gradient(115deg,#521b62,#261b44_54%,#151e3d)] p-4 text-left shadow-[0_0_28px_#c026d333] enabled:hover:border-fuchsia-100 disabled:opacity-50 sm:p-5">
                <MemberStockVaultIcon className="size-16 shrink-0 drop-shadow-[0_0_12px_#f0abfc]" />
                <span>
                  <strong className="block text-xl font-black text-fuchsia-100">{vault.label}</strong>
                  <span className="block text-sm font-bold text-amber-100">{formatCoins(vault.cost)} coins</span>
                  <span className="mt-1 block text-sm text-slate-200">3 guaranteed live Member Stock drops · rare or better card · 15% coin jackpot</span>
                </span>
              </button>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(packs).filter(([key]) => key !== 'stock-vault').map(([key, pack]) => (
                <button
                  key={key}
                  type="button"
                  disabled={!!busy}
                  onClick={() => setPackReveal({ ...pack, key })}
                  className="rounded-2xl border border-white/10 bg-black/25 p-4 text-left transition hover:border-amber-200/30 hover:bg-amber-200/10 disabled:opacity-50"
                >
                  <BadgeDollarSign className="mb-2 h-5 w-5 text-amber-200" aria-hidden="true" />
                  <div className="font-bold">{pack.label}</div>
                  <div className="mt-1 text-sm text-white/70">{formatCoins(pack.cost)} coins · {pack.count} cards</div>
                  <div className="mt-1 text-xs font-bold text-fuchsia-200">{Math.round(pack.stockDropChance * 100)}% Member Stock drop</div>
                  {pack.minRarity && <div className="mt-1 text-xs capitalize text-amber-100">{pack.minRarity} or better</div>}
                </button>
              ))}
            </div>
          </SystemPanel>

          <section>
            <SectionHeader
              title="Member cards"
              description={`${cards.length} distinct cards. Spend duplicate copies to craft or upgrade.`}
              action={(
                <ActionButton
                  disabled={Boolean(busy) || !canCraft}
                  onClick={() => post('/craft')}
                >
                  <Hammer className="mr-2 inline h-4 w-4" />Craft duplicates
                </ActionButton>
              )}
            />
            {cards.length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {cards.map(card => {
                  const required = Math.min(10, 2 + card.level);
                  const lacksCopies = card.quantity < required;
                  return (
                    <article key={card._id} className="space-y-2">
                      <CardFoil card={card} />
                      <ActionButton
                        className="w-full"
                        disabled={Boolean(busy) || lacksCopies}
                        onClick={() => post('/cards/upgrade', { cardKey: card.cardKey })}
                      >
                        Upgrade {card.name} · {required} copies
                      </ActionButton>
                    </article>
                  );
                })}
              </div>
            ) : <p className="glass-card p-5 text-sm text-white/65">Open a pack to start your collection.</p>}
          </section>
        </div>
      )}

      {data && activeTab === 'raids' && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <SystemPanel icon={Swords} title="Boss Raid" tone="rose">
            <motion.div animate={raidImpact} className="space-y-3">
              {data.raid ? (
                <div>
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <strong>{data.raid.name}</strong>
                    <span>{formatCoins(data.raid.hp)} / {formatCoins(data.raid.maxHp)} HP</span>
                  </div>
                  <progress aria-label="Boss health" className="mt-2 h-2 w-full accent-rose-400" value={data.raid.hp} max={data.raid.maxHp} />
                </div>
              ) : <p className="text-sm text-white/65">The next attack starts a new raid.</p>}
              <CoinAction label="Attack amount" action="Attack" variant="rose" initialAmount="2500" disabled={!!busy} onSubmit={startRaidAttack} />
              {lastHit && <p role="status" className="text-sm font-semibold text-rose-100">{formatCoins(lastHit.damage)} damage to {lastHit.raid.name}{pendingRaid ? ' · Defeated' : ''}</p>}
            </motion.div>
            {pendingRaid && (
              <ActionButton
                variant="emerald"
                className="mt-3"
                disabled={!!busy}
                onClick={() => post(`/raid/${pendingRaid._id}/claim`, {}, () => setLastHit(null))}
              >
                Claim raid reward
              </ActionButton>
            )}
          </SystemPanel>

          <SystemPanel icon={Building2} title="Guild" tone="emerald">
            {data.guild ? (
              <div className="space-y-3">
                <div>
                  <div className="text-2xl font-black">{data.guild.name}</div>
                  <p className="text-sm text-white/70">{data.guild.tag} · Level {data.guild.level} · Treasury {formatCoins(data.guild.treasury)} coins</p>
                </div>
                <label className="block text-sm text-white/70">
                  Share this guild ID to invite someone
                  <input readOnly value={data.guild._id} onFocus={event => event.target.select()} className="input mt-1 px-3 py-2 font-mono text-white" />
                </label>
                <CoinAction label="Contribution" action="Contribute" variant="emerald" disabled={!!busy} onSubmit={amount => post('/guilds/contribute', { amount })} />
              </div>
            ) : (
              <div className="space-y-5">
                <form onSubmit={createGuild} className="space-y-2">
                  <label className="block text-sm text-white/70">Guild name<input name="name" required maxLength={32} className="input mt-1 px-3 py-2 text-white" /></label>
                  <label className="block text-sm text-white/70">Tag<input name="tag" required maxLength={5} className="input mt-1 px-3 py-2 text-white" /></label>
                  <ActionButton type="submit" variant="emerald" disabled={!!busy}>Create guild</ActionButton>
                </form>
                <form onSubmit={joinGuild} className="space-y-2 border-t border-white/10 pt-4">
                  <label className="block text-sm text-white/70">Guild ID<input name="id" required className="input mt-1 px-3 py-2 text-white" /></label>
                  <ActionButton type="submit" disabled={!!busy}>Join guild</ActionButton>
                </form>
              </div>
            )}
          </SystemPanel>
        </div>
      )}

      {data && activeTab === 'auctions' && (
        <div className="space-y-4">
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <SystemPanel icon={Landmark} title="Active auctions">
              <div className="space-y-2">
                {data.auctions.map(auction => {
                  const ended = Date.parse(auction.endsAt) <= Date.now();
                  const endsText = ended ? 'Ended' : `Ends ${new Date(auction.endsAt).toLocaleString()}`;
                  return (
                    <BoardItem
                      key={auction._id}
                      title={auction.title}
                      meta={`Current bid ${formatCoins(auction.currentBid)} · ${endsText}`}
                      action={ended ? (
                        isStaff ? <ActionButton disabled={!!busy} onClick={() => post(`/auctions/${auction._id}/settle`)}>Settle</ActionButton> : null
                      ) : (
                        <CoinAction label="Bid amount" action="Bid" min={(auction.currentBid || 0) + 1} disabled={!!busy} onSubmit={amount => post(`/auctions/${auction._id}/bid`, { amount })} />
                      )}
                    />
                  );
                })}
                {!data.auctions.length && <p className="text-sm text-white/65">No active auctions.</p>}
              </div>
            </SystemPanel>

            <SystemPanel icon={Banknote} title="Coin staking" description="Lock coins for seven days at 14% APR." tone="amber">
              <CoinAction label="Stake amount" action="Stake" disabled={!!busy} onSubmit={amount => post('/staking', { amount, days: 7 })} />
              <div className="mt-4 space-y-2">
                {data.stakes.map(stake => {
                  const stakeLocked = Date.parse(stake.lockedUntil) > Date.now();
                  return (
                    <BoardItem
                      key={stake._id}
                      title={`${formatCoins(stake.amount)} coins staked`}
                      meta={`Unlocks ${new Date(stake.lockedUntil).toLocaleDateString()}`}
                      action={(
                        <ActionButton
                          disabled={Boolean(busy) || stakeLocked}
                          onClick={() => post(`/staking/${stake._id}/claim`)}
                        >
                          Claim
                        </ActionButton>
                      )}
                    />
                  );
                })}
                {!data.stakes.length && <p className="text-sm text-white/65">You have no active stakes.</p>}
              </div>
            </SystemPanel>
          </div>

          <details className="glass-card p-4">
            <summary className="cursor-pointer text-sm font-semibold">Loans, insurance &amp; market events</summary>
            <div className="mt-4 space-y-3">
              <CoinAction label="Loan amount" action="Borrow" disabled={!!busy} onSubmit={amount => post('/loans', { amount })} />
              {data.loans.map(loan => (
                <BoardItem
                  key={loan._id}
                  title={`Loan due · ${formatCoins(loan.outstanding)} coins`}
                  meta={`Rate ${Math.round((loan.interestRate || 0) * 100)}%`}
                  action={<ActionButton disabled={!!busy} onClick={() => post(`/loans/${loan._id}/repay`)}>Repay</ActionButton>}
                />
              ))}
              {data.policies.map(policy => (
                <BoardItem key={policy._id} title={`${policy.type} insurance`} meta={`Expires ${new Date(policy.expiresAt).toLocaleString()}`} />
              ))}
              {data.events.map(event => (
                <BoardItem key={event._id} title={event.name} meta={`Ends ${new Date(event.endsAt).toLocaleString()}`} />
              ))}
              <div className="flex flex-wrap gap-2">
                <ActionButton disabled={!!busy} onClick={() => post('/insurance', { type: 'casino' })}>Buy casino insurance · 1,500 coins</ActionButton>
                <ActionButton disabled={!!busy} onClick={() => post('/events')}>Start market event</ActionButton>
              </div>
            </div>
          </details>
        </div>
      )}

      {packReveal && <PackReveal pack={packReveal} onRip={onOpened => post('/cards/open-pack', { pack: packReveal.key }, onOpened)} onClose={() => setPackReveal(null)} />}
    </PageFrame>
  );
}
