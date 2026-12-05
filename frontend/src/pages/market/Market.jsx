import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeDollarSign,
  RotateCcw,
  ShieldAlert,
  TrendingUp
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../api';
import RollingBalance from '../../components/RollingBalance';
import { EmptyState, PageFrame, PageHero, RiskBadge, StatCard } from '../../components/ui/page';
import soundEngine from '../../utils/soundEngine';

const CATEGORY_TONE = {
  stock: 'from-sky-500/20 to-cyan-500/10',
  crypto: 'from-violet-500/20 to-fuchsia-500/10',
  option: 'from-amber-500/20 to-orange-500/10',
  'rps-member': 'from-emerald-500/20 to-lime-500/10'
};

const ART_PALETTE = {
  stock: ['#0ea5e9', '#67e8f9', '#0f172a'],
  crypto: ['#8b5cf6', '#f0abfc', '#111827'],
  option: ['#f59e0b', '#fde68a', '#1f1300'],
  'rps-member': ['#10b981', '#bef264', '#052e1a']
};

const formatPercent = (value) => `${((Number(value) || 0) * 100).toFixed(1)}%`;
const formatMultiplier = (value) => `${Number(value || 1).toFixed(1)}x`;
const PAGE_SIZE_OPTIONS = [12, 24, 48];
const MARKET_CATEGORIES = [
  ['rps-member', 'Member Stocks'],
  ['all', 'All'],
  ['stock', 'Stocks'],
  ['crypto', 'Crypto'],
  ['option', 'Options'],
];
const assetArtworkCache = new Map();

function riskBand(asset) {
  const risk = Number(asset.risk) || 0;
  if (risk >= 0.75) return 'high';
  if (risk >= 0.45) return 'medium';
  return 'low';
}

function assetTag(asset) {
  if (asset.category === 'option') return asset.symbol.includes('PUT') ? 'put option' : 'call option';
  if (asset.category === 'rps-member') return 'member stock';
  if (asset.externalProvider) return 'live quote';
  return 'simulated';
}

function assetArtworkSrc(asset) {
  if (asset.logoUrl || asset.image) return asset.logoUrl || asset.image;
  const key = `${asset.symbol}:${asset.category}`;
  const cached = assetArtworkCache.get(key);
  if (cached) return cached;
  const [a, b, c] = ART_PALETTE[asset.category] || ART_PALETTE.stock;
  const symbol = String(asset.symbol || '?').slice(0, 9);
  const category = String(asset.category || 'asset').replace('-', ' ').toUpperCase();
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
      <defs>
        <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stop-color="${a}"/>
          <stop offset="58%" stop-color="${b}"/>
          <stop offset="100%" stop-color="${c}"/>
        </linearGradient>
        <radialGradient id="r" cx="68%" cy="20%" r="65%">
          <stop offset="0%" stop-color="white" stop-opacity=".65"/>
          <stop offset="100%" stop-color="white" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="320" height="220" rx="34" fill="url(#g)"/>
      <circle cx="255" cy="38" r="110" fill="url(#r)"/>
      <path d="M0 166 C58 126 92 196 151 154 C205 116 238 126 320 78 L320 220 L0 220Z" fill="rgba(2,6,23,.38)"/>
      <path d="M42 142 L90 102 L129 126 L177 76 L228 96 L279 44" fill="none" stroke="rgba(255,255,255,.72)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="279" cy="44" r="11" fill="white" fill-opacity=".9"/>
      <text x="28" y="67" fill="white" font-family="Inter,Arial,sans-serif" font-size="19" font-weight="800" letter-spacing="4">${category}</text>
      <text x="28" y="118" fill="white" font-family="Inter,Arial,sans-serif" font-size="44" font-weight="900" letter-spacing="1">${symbol}</text>
      <text x="28" y="187" fill="rgba(255,255,255,.74)" font-family="Inter,Arial,sans-serif" font-size="16" font-weight="700">RPS MARKET CARD</text>
    </svg>`;
  const src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  assetArtworkCache.set(key, src);
  return src;
}

const Sparkline = React.memo(function Sparkline({ values, label }) {
  const series = useMemo(() => {
    const prices = (values ?? []).filter(Number.isFinite);
    if (prices.length < 2) return null;
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min;
    const points = prices.map((price, i) => `${(2 + 156 * i / (prices.length - 1)).toFixed(2)},${(range ? 38 - 34 * (price - min) / range : 21).toFixed(2)}`).join(' ');
    return { points, min, max, rising: prices.at(-1) >= prices[0] };
  }, [values]);

  if (!series) return <p className="text-xs text-slate-300">Price history is still building</p>;
  return (
    <svg viewBox="0 0 160 42" role="img" aria-label={`${label}, low ${series.min}, high ${series.max}`} className="h-11 w-full">
      <path d="M2 38H158 M2 21H158" stroke="#ffffff20" strokeDasharray="3 4" />
      <polyline points={series.points} stroke={series.rising ? '#6ee7b7' : '#fda4af'} strokeWidth="2"
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" fill="none" />
    </svg>
  );
});

function PriceHistory({ symbol, token }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch(`${API_BASE}/api/markets/${encodeURIComponent(symbol)}/history`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not load price history.');
      if (!controller.signal.aborted) setHistory(data.priceHistory);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [retry, symbol, token]);

  const values = useMemo(() => history?.map(point => point.price), [history]);
  if (error) return <p role="alert" className="flex items-center gap-2 text-xs text-rose-200">
    {error}
    <button type="button" aria-label="Retry loading price history" title="Retry" onClick={() => setRetry(value => value + 1)}><RotateCcw size={16} /></button>
  </p>;
  return history ? <div className="space-y-1">
    <Sparkline values={values} label={`${symbol} price history`} />
    <p className="text-xs text-slate-300">{history.length} recorded quotes</p>
  </div> : <p role="status" className="text-xs text-slate-300">Loading price history…</p>;
}

function MarketChart({ asset, token }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <Sparkline values={asset.sparkline} label={`${asset.symbol} recent prices`} />
      <details onToggle={event => setExpanded(event.currentTarget.open)} className="mt-1 text-xs text-cyan-100">
        <summary className="cursor-pointer">Price history</summary>
        {expanded && <PriceHistory symbol={asset.symbol} token={token} />}
      </details>
    </div>
  );
}

function AssetArt({ asset }) {
  return (
    <div className="relative h-36 overflow-hidden rounded-[26px] border border-white/10 bg-black/20 shadow-[0_24px_70px_rgba(0,0,0,0.22)] sm:h-40 lg:w-52">
      <img
        src={assetArtworkSrc(asset)}
        alt={`${asset.name} market card`}
        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
        loading="lazy"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-white/5" />
      <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-[0.22em] text-white/60">{asset.category?.replace('-', ' ')}</div>
          <div className="text-xl font-black text-white drop-shadow">{asset.symbol}</div>
        </div>
        <div className="rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-semibold text-white/80">
          {Number(asset.currentPrice || 0).toLocaleString()}
        </div>
      </div>
    </div>
  );
}

export default function Market() {
  const { token, syncBalance, user } = useAuth();
  const [market, setMarket] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [amounts, setAmounts] = useState({});
  const [categoryFilter, setCategoryFilter] = useState('rps-member');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState('symbol');
  const [pageSize, setPageSize] = useState(12);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const request = useRef(null);
  const actionPending = useRef(false);
  const deferredQuery = useDeferredValue(query);

  const loadMarket = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (actionPending.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`${API_BASE}/api/markets?category=${encodeURIComponent(categoryFilter)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to load market');
      if (!controller.signal.aborted) setMarket({ ...data, snapshotCategory: categoryFilter });
    } catch (err) {
      if (!controller.signal.aborted) setLoadError(err.message);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [categoryFilter, token]);

  useEffect(() => {
    void loadMarket();
    return () => request.current?.abort();
  }, [loadMarket]);

  const assets = useMemo(() => market?.assets || [], [market?.assets]);
  const assetsBySymbol = useMemo(() => new Map(assets.map(asset => [asset.symbol, asset])), [assets]);
  const portfolio = useMemo(() => (market?.portfolio ?? []).map(position => {
    const currentPrice = assetsBySymbol.get(position.symbol)?.currentPrice ?? position.currentPrice;
    const currentValue = Math.round(position.quantity * currentPrice);
    return { ...position, currentPrice, currentValue, gainLoss: currentValue - Math.round(position.quantity * position.avgPrice) };
  }), [assetsBySymbol, market?.portfolio]);
  const positionsBySymbol = useMemo(() => new Map(portfolio.map(position => [position.symbol, position])), [portfolio]);
  const portfolioValue = portfolio.reduce((sum, position) => sum + position.currentValue, 0);
  const changingCategory = market?.snapshotCategory !== categoryFilter;
  const filteredAssets = useMemo(() => {
    if (changingCategory) return [];
    const queryValue = deferredQuery.trim().toLowerCase();
    return assets
      .filter((asset) => {
        const matchesRisk = riskFilter === 'all' || riskBand(asset) === riskFilter;
        const haystack = `${asset.symbol} ${asset.name} ${asset.description} ${asset.category}`.toLowerCase();
        return matchesRisk && haystack.includes(queryValue);
      })
      .sort((a, b) => {
        if (sortBy === 'price-desc') return Number(b.currentPrice || 0) - Number(a.currentPrice || 0);
        if (sortBy === 'price-asc') return Number(a.currentPrice || 0) - Number(b.currentPrice || 0);
        if (sortBy === 'risk-desc') return Number(b.risk || 0) - Number(a.risk || 0);
        if (sortBy === 'dividend-desc') return Number(b.dividendYield || 0) - Number(a.dividendYield || 0);
        if (sortBy === 'name') return String(a.name || '').localeCompare(String(b.name || ''));
        return String(a.symbol || '').localeCompare(String(b.symbol || ''));
      });
  }, [assets, changingCategory, deferredQuery, riskFilter, sortBy]);
  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedAssets = filteredAssets.slice((safePage - 1) * pageSize, safePage * pageSize);
  const totalGainLoss = portfolio.reduce((sum, position) => sum + Number(position.gainLoss || 0), 0);
  const nextThreshold = market?.nextThreshold ?? market?.threshold;
  const canPrestige = nextThreshold == null ? market?.canPrestige : market.balance >= nextThreshold;

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, riskFilter, sortBy, deferredQuery, pageSize]);

  const tradeReady = market && !loading && !changingCategory;
  const submitTrade = async (symbol, side, sellAll = false) => {
    if (actionPending.current || request.current || !tradeReady) return;
    const quantity = Number(amounts[symbol] ?? 1);
    if (!sellAll && (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000)) {
      toast.error('Enter a whole quantity from 1 to 10,000.');
      return;
    }
    actionPending.current = true;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/markets/${side}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(sellAll ? { symbol, sellAll: true } : { symbol, quantity })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Trade failed');
      syncBalance(data.balance);
      soundEngine.chip();
      const tradeQuote = data.portfolio.find(position => position.symbol === symbol)?.currentPrice;
      setMarket(prev => ({
        ...prev,
        assets: tradeQuote == null ? prev.assets : prev.assets.map(asset => asset.symbol === symbol ? { ...asset, currentPrice: tradeQuote } : asset),
        balance: data.balance,
        portfolio: data.portfolio,
      }));
      toast.success(side === 'buy' ? 'Position added.' : 'Position sold.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };

  const claimDividends = async () => {
    if (actionPending.current || request.current || !tradeReady) return;
    actionPending.current = true;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/markets/dividends`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to claim dividends');
      syncBalance(data.balance);
      if (data.dividendTotal > 0) soundEngine.win();
      setMarket(prev => ({
        ...prev,
        balance: data.balance,
        portfolio: data.portfolio,
        portfolioValue: data.portfolioValue
      }));
      toast.success(data.dividendTotal ? `Collected ${Number(data.dividendTotal || 0).toLocaleString()} in dividends.` : 'No dividends available yet.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };

  const prestige = async () => {
    if (actionPending.current || request.current || !tradeReady) return;
    actionPending.current = true;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/markets/prestige`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Prestige failed');
      syncBalance(data.balance, {
        prestigeLevel: data.prestigeLevel,
        prestigeMultiplier: data.prestigeMultiplier,
      });
      soundEngine.win();
      setMarket(prev => ({
        ...prev,
        balance: data.balance,
        prestigeLevel: data.prestigeLevel,
        prestigeMultiplier: data.prestigeMultiplier,
        nextThreshold: data.nextThreshold,
        nextMultiplier: data.nextMultiplier,
        threshold: data.nextThreshold,
        canPrestige: false,
        portfolio: [],
        portfolioValue: 0
      }));
      toast.success('Prestige complete.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };

  return (
    <PageFrame className="bg-[radial-gradient(circle_at_18%_4%,rgba(56,189,248,0.16),transparent_35%),radial-gradient(circle_at_92%_2%,rgba(16,185,129,0.11),transparent_30%),linear-gradient(180deg,#04070f_0%,#09090b_55%,#020202_100%)]">
      <div className="space-y-6">
        <PageHero
          title="Market floor"
          actions={
            <>
              <StatCard label="Balance" value={<RollingBalance value={market?.balance ?? user?.balance} />} tone="text-cyan-100" />
              <StatCard label="Portfolio" value={portfolioValue.toLocaleString()} tone="text-emerald-100" />
              <StatCard label="P/L" value={`${totalGainLoss >= 0 ? '+' : ''}${totalGainLoss.toLocaleString()}`} tone={totalGainLoss >= 0 ? 'text-emerald-100' : 'text-rose-100'} />
              <StatCard label="Prestige" value={`Lv ${market?.prestigeLevel ?? 0} · ${formatMultiplier(market?.prestigeMultiplier)}`} tone="text-amber-100" />
            </>
          }
        />

        <div className="rounded-[28px] border border-white/10 bg-white/[0.045] p-4 backdrop-blur-xl">
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={loadMarket}
              disabled={busy || loading}
              aria-label="Refresh market"
              title="Refresh market"
              className="inline-flex items-center rounded-full border border-white/10 px-3 py-2 text-white/85 transition enabled:hover:bg-white/10 disabled:opacity-50"
            >
              <RotateCcw size={17} />
            </button>
            <button
              type="button"
              onClick={claimDividends}
              disabled={busy || !tradeReady}
              className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-4 py-2 text-sm text-emerald-100 transition hover:bg-emerald-400/15 disabled:opacity-50"
            >
              <BadgeDollarSign size={16} />
              Claim dividends
            </button>
            <button
              type="button"
              onClick={prestige}
              disabled={busy || !tradeReady || !canPrestige}
              className="inline-flex items-center gap-2 rounded-full border border-amber-400/20 bg-amber-400/10 px-4 py-2 text-sm text-amber-100 transition hover:bg-amber-400/15 disabled:opacity-40"
            >
              <ShieldAlert size={16} />
              Prestige reset
            </button>
            <span className="inline-flex items-center rounded-full border border-white/10 bg-black/20 px-4 py-2 text-xs uppercase tracking-[0.25em] text-white/55">
              Next prestige {Number(nextThreshold ?? 500000).toLocaleString()} · {formatMultiplier(market?.nextMultiplier)}
            </span>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto]">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search assets, symbols, or descriptions"
              className="input px-4 py-3 outline-hidden"
            />
            <div className="flex flex-wrap gap-2">
              {MARKET_CATEGORIES.map(([category, label]) => (
                <button
                  key={category}
                  type="button"
                  aria-pressed={categoryFilter === category}
                  disabled={busy}
                  onClick={() => setCategoryFilter(category)}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold capitalize transition ${
                    categoryFilter === category
                      ? 'border-cyan-200/35  text-cyan-50'
                      : 'border-white/10 bg-black/20  hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_1fr_auto]">
            <div className="flex flex-wrap gap-2">
              {['all', 'low', 'medium', 'high'].map(level => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setRiskFilter(level)}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold capitalize transition ${
                    riskFilter === level
                      ? 'border-emerald-200/35  text-emerald-50'
                      : 'border-white/10 bg-black/20  hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {level === 'all' ? 'All risk' : `${level} risk`}
                </button>
              ))}
            </div>
            <select value={sortBy} onChange={event => setSortBy(event.target.value)} className="select px-4 py-3 text-sm outline-hidden">
              <option value="symbol">Sort by symbol</option>
              <option value="name">Sort by name</option>
              <option value="price-desc">Price high to low</option>
              <option value="price-asc">Price low to high</option>
              <option value="risk-desc">Highest risk</option>
              <option value="dividend-desc">Highest dividend</option>
            </select>
            <select value={pageSize} onChange={event => setPageSize(Number(event.target.value))} className="select px-4 py-3 text-sm outline-hidden">
              {PAGE_SIZE_OPTIONS.map(size => <option key={size} value={size}>{size} per page</option>)}
            </select>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-white/55">
            <span>
              Showing {filteredAssets.length ? ((safePage - 1) * pageSize) + 1 : 0}-{Math.min(safePage * pageSize, filteredAssets.length)} of {filteredAssets.length.toLocaleString()} assets
            </span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))} className="rounded-full border border-white/10 bg-black/20 px-4 py-2 disabled:opacity-40">Prev</button>
              <span className="rounded-full border border-white/10 bg-black/20 px-4 py-2">{safePage} / {totalPages}</span>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(value => Math.min(totalPages, value + 1))} className="rounded-full border border-white/10 bg-black/20 px-4 py-2 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.55fr_0.95fr]">
          <div className="space-y-4">
            {loading && <p role="status" className="rounded-xl border border-white/10 p-4 text-slate-200">Loading quotes…</p>}
            {loadError && <p role="alert" className="rounded-xl border border-rose-300/20 p-4 text-rose-200">{loadError}</p>}
            {pagedAssets.map(asset => (
              <article
                key={asset.symbol}
                className={`group rounded-[28px] border border-white/10 bg-gradient-to-br ${CATEGORY_TONE[asset.category] || 'from-white/10 to-white/5'} p-5 shadow-xl`}
              >
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  <AssetArt asset={asset} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em]">
                        {asset.symbol}
                      </span>
                      <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-white/65">
                        {asset.category}
                      </span>
                      <RiskBadge value={asset.risk} />
                      <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-white/65">
                        {assetTag(asset)}
                      </span>
                      {asset.externalProvider && (
                        <span className="rounded-full border border-sky-200/15 bg-sky-300/10 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-sky-100/80">
                          {asset.externalProvider}
                        </span>
                      )}
                      {asset.linkedTo && (
                        <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-white/65">
                          linked to {asset.linkedTo}
                        </span>
                      )}
                    </div>
                    <h2 className="text-2xl font-semibold">{asset.name}</h2>
                    <p className="max-w-2xl text-sm text-white/70">{asset.description}</p>
                    <div className="flex flex-wrap gap-4 text-sm text-white/75">
                      <span className="inline-flex items-center gap-2">
                        <TrendingUp size={16} /> {asset.currentPrice} coins
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <ArrowUpRight size={16} /> risk {formatPercent(asset.risk)}
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <ArrowDownLeft size={16} /> dividend {formatPercent(asset.dividendYield)}
                      </span>
                      {asset.externalUpdatedAt && (
                        <span className="inline-flex items-center gap-2 text-white/55">
                          External {asset.externalPrice ? Number(asset.externalPrice).toLocaleString() : 'n/a'} · {new Date(asset.externalUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid w-full items-start gap-3 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_13rem]">
                  <MarketChart asset={asset} token={token} />
                  <div className="rounded-[24px] border border-white/10 bg-black/20 p-4">
                    <label htmlFor={`quantity-${asset.symbol}`} className="mb-2 block text-xs uppercase tracking-wider text-white/65">Shares</label>
                    <input
                      id={`quantity-${asset.symbol}`}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="10000"
                      value={amounts[asset.symbol] ?? 1}
                      onChange={(e) => setAmounts(prev => ({ ...prev, [asset.symbol]: e.target.value }))}
                      className="w-full rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3 text-white outline-hidden focus:border-white/20"
                    />
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busy || !tradeReady}
                        onClick={() => submitTrade(asset.symbol, 'buy')}
                        className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 transition hover:opacity-90 disabled:opacity-50"
                      >
                        Buy
                      </button>
                      <button
                        type="button"
                        disabled={busy || !tradeReady || (positionsBySymbol.get(asset.symbol)?.quantity ?? 0) < 1}
                        onClick={() => submitTrade(asset.symbol, 'sell')}
                        className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-white transition  disabled:opacity-50"
                      >
                        Sell
                      </button>
                    </div>
                  </div>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <aside className="space-y-4">
            <div className="rounded-[28px] border border-white/10 bg-white/[0.06] p-5 backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Holdings</h2>
                <span className="text-xs uppercase tracking-[0.3em] text-white/45">{portfolio.length} positions</span>
              </div>
              <div className="mt-4 space-y-3">
                {portfolio.length ? portfolio.map(position => (
                  <div key={position.symbol} className="rounded-2xl border border-white/10 bg-black/20 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold">{position.name}</div>
                        <div className="text-xs uppercase tracking-[0.25em] text-white/45">{position.symbol}</div>
                      </div>
                      <div className={`text-sm font-semibold ${position.gainLoss >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {position.gainLoss >= 0 ? '+' : ''}{position.gainLoss}
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-white/70">
                      <div>Qty {position.quantity}</div>
                      <div>Avg {Math.round(position.avgPrice).toLocaleString()}</div>
                      <div>Now {Number(position.currentPrice || 0).toLocaleString()}</div>
                      <div>Value {Number(position.currentValue || 0).toLocaleString()}</div>
                      <div>Dividend {formatPercent(position.dividendYield)}</div>
                      <div className={position.category === 'rps-member' ? 'text-emerald-200' : 'text-white/70'}>{position.category?.replace('-', ' ')}</div>
                    </div>
                    <button type="button" disabled={busy || !tradeReady} onClick={() => submitTrade(position.symbol, 'sell', true)}
                      aria-label={`Sell all ${position.symbol}`}
                      className="mt-3 rounded-lg border border-rose-300/25 bg-rose-300/10 px-3 py-2 text-sm font-semibold text-rose-100 enabled:hover:bg-rose-300/20 disabled:opacity-50">
                      Sell all
                    </button>
                  </div>
                )) : <EmptyState title="No positions yet" description="Buy a stock, crypto asset, option, or member asset to start building exposure." />}
              </div>
            </div>

            <div className="rounded-[28px] border border-white/10 bg-white/[0.06] p-5 backdrop-blur-xl">
              <h2 className="text-lg font-semibold">How it moves</h2>
              <ul className="mt-3 space-y-2 text-sm text-white/70">
                <li>RPS member assets react to match outcomes.</li>
                <li>Higher-risk assets swing harder but can pay off faster.</li>
                <li>Dividends can be claimed once per day.</li>
                <li>Prestige resets cash and holdings, then raises future rewards.</li>
              </ul>
            </div>
          </aside>
        </div>
        {!loading && !loadError && !filteredAssets.length && (
          <EmptyState title="No assets match" description="Clear the search or switch categories." />
        )}
      </div>
    </PageFrame>
  );
}
