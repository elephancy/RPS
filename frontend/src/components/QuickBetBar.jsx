import React from 'react';
import { RotateCcw } from 'lucide-react';
import soundEngine from '../utils/soundEngine';

const clampInt = (n, min, max) => Math.max(min, Math.min(max, Math.floor(Number(n) || 0)));

export default function QuickBetBar({
  value,
  onChange,
  balance = 0,
  min = 10,
  max = 100000,
  disabled = false,
  lastBet = null,
  label = 'Wager',
  compact = false,
}) {
  const safeBalance = Math.max(0, Math.floor(Number(balance) || 0));
  const cap = Math.max(min, Math.min(max, safeBalance || max));
  const current = Math.max(0, Math.floor(Number(value) || 0));

  const apply = (next) => {
    if (disabled) return;
    soundEngine.chip();
    const bounded = safeBalance > 0 ? clampInt(next, Math.min(min, safeBalance), Math.min(max, safeBalance)) : clampInt(next, min, max);
    onChange(String(bounded));
  };

  const presets = [
    { key: 'min', label: 'Min', fn: () => min },
    { key: 'half', label: '1/2', fn: () => Math.max(min, Math.floor((current || min) / 2)) },
    { key: 'double', label: '2x', fn: () => Math.max(min, (current || min) * 2) },
    { key: '+100', label: '+100', fn: () => current + 100 },
    { key: '+1k', label: '+1k', fn: () => current + 1000 },
    { key: '10%', label: '10%', fn: () => Math.max(min, Math.floor(safeBalance * 0.1)) },
    { key: 'max', label: 'Max', fn: () => cap },
  ];

  return (
    <div className={`rounded-2xl border border-white/10 bg-black/30 ${compact ? 'p-3' : 'p-4'}`}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="uppercase tracking-[0.24em] text-white/50">{label}</span>
        <span className="font-semibold text-cyan-200/85">
          Avail: {safeBalance.toLocaleString()} coins
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          aria-label={label}
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={String(min)}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/45 px-3.5 py-2.5 text-center text-base font-bold text-white outline-hidden focus:border-cyan-300/60"
        />
        {lastBet > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => apply(lastBet)}
            title={`Rebet ${lastBet.toLocaleString()}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-2.5 text-xs font-bold text-amber-100 transition hover:bg-amber-400/20 disabled:opacity-40"
          >
            <RotateCcw size={14} />
            <span>Rebet</span>
          </button>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {presets.map((preset) => (
          <button
            key={preset.key}
            type="button"
            disabled={disabled}
            onClick={() => apply(preset.fn())}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition active:scale-95 disabled:opacity-40 ${
              preset.key === 'max'
                ? 'border-pink-400/35 bg-pink-500/15 text-pink-100 hover:bg-pink-500/25'
                : 'border-white/10 bg-white/[0.06] text-white/85 hover:border-white/25 hover:bg-white/[0.12]'
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
