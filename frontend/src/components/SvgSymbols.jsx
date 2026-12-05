import React from 'react';

export function RpsMoveIcon({ move, className = 'h-10 w-10' }) {
  if (move === 'rock') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="rpsRock" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop stopColor="#e2e8f0" />
            <stop offset="1" stopColor="#64748b" />
          </linearGradient>
        </defs>
        <path
          d="M16 32c0-9 7-18 16-18s18 6 19 16c1 10-5 20-17 21-12 1-18-8-18-19Z"
          fill="url(#rpsRock)"
          stroke="#f8fafc"
          strokeWidth="2.5"
        />
        <path d="M24 25l8-4 9 5-4 10-12 2-1-13Z" fill="rgba(15,23,42,0.28)" />
      </svg>
    );
  }
  if (move === 'paper') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="rpsPaper" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
            <stop stopColor="#a5f3fc" />
            <stop offset="1" stopColor="#0284c7" />
          </linearGradient>
        </defs>
        <rect x="14" y="10" width="36" height="44" rx="7" fill="url(#rpsPaper)" stroke="#ecfeff" strokeWidth="2.5" />
        <path d="M22 22h20M22 31h20M22 40h13" stroke="#082f49" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="rpsScissors" x1="12" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fda4af" />
          <stop offset="1" stopColor="#e11d48" />
        </linearGradient>
      </defs>
      <path d="M18 14l26 30M46 14L20 44" stroke="url(#rpsScissors)" strokeWidth="6" strokeLinecap="round" />
      <circle cx="19" cy="46" r="7" fill="#0f172a" stroke="#fda4af" strokeWidth="3" />
      <circle cx="45" cy="46" r="7" fill="#0f172a" stroke="#fda4af" strokeWidth="3" />
    </svg>
  );
}

export function MineGemIcon({ className = 'h-6 w-6' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <polygon points="24,4 42,18 34,42 14,42 6,18" fill="#34d399" stroke="#d1fae5" strokeWidth="2.5" />
      <polygon points="24,10 35,19 24,36 13,19" fill="#059669" opacity="0.65" />
    </svg>
  );
}

export function MineBombIcon({ className = 'h-6 w-6' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <circle cx="24" cy="27" r="14" fill="#ef4444" stroke="#fecaca" strokeWidth="2.5" />
      <path d="M24 13V7M30 15l4-5M18 15l-4-5" stroke="#fde047" strokeWidth="3" strokeLinecap="round" />
      <circle cx="19" cy="23" r="3" fill="#fee2e2" opacity="0.7" />
    </svg>
  );
}

const SLOT_PALETTES = {
  '7': { label: 'Seven', bg: ['#fef08a', '#dc2626'], shape: 'seven' },
  '7️⃣': { label: 'Seven', bg: ['#fef08a', '#dc2626'], shape: 'seven' },
  '💎': { label: 'Diamond', bg: ['#a5f3fc', '#1d4ed8'], shape: 'diamond' },
  '👑': { label: 'Crown', bg: ['#fde68a', '#9333ea'], shape: 'crown' },
  '⭐': { label: 'Star', bg: ['#fde047', '#ea580c'], shape: 'star' },
  '🍒': { label: 'Cherry', bg: ['#fda4af', '#be123c'], shape: 'orb' },
  '🔔': { label: 'Bell', bg: ['#fef08a', '#ca8a04'], shape: 'bell' },
  '🍀': { label: 'Clover', bg: ['#86efac', '#15803d'], shape: 'diamond' },
  '🔥': { label: 'Flame', bg: ['#fdba74', '#b91c1c'], shape: 'star' },
  '🪙': { label: 'Coin', bg: ['#fde68a', '#b45309'], shape: 'orb' },
  '💰': { label: 'Jackpot', bg: ['#6ee7b7', '#047857'], shape: 'crown' },
  '🌈': { label: 'Prism', bg: ['#67e8f9', '#c026d3'], shape: 'diamond' },
  '🃏': { label: 'Wild', bg: ['#f0abfc', '#4c1d95'], shape: 'star' },
  '💣': { label: 'Blast', bg: ['#cbd5e1', '#1e293b'], shape: 'orb' },
};

export function SlotVectorSymbol({ value }) {
  const meta = SLOT_PALETTES[value] || {
    label: value && value !== '❔' ? 'Spin' : 'Ready',
    bg: ['#67e8f9', '#334155'],
    shape: 'orb',
  };
  const [c1, c2] = meta.bg;

  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center rounded-[22px] border border-white/15 p-2"
      style={{ background: `linear-gradient(145deg, ${c1}33, ${c2}aa)` }}
    >
      <svg viewBox="0 0 48 48" className="h-10 w-10 sm:h-12 sm:w-12" fill="none" aria-hidden="true">
        {meta.shape === 'seven' && (
          <path d="M12 10h24L22 40" stroke={c1} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {meta.shape === 'diamond' && (
          <polygon points="24,5 42,20 24,43 6,20" fill={c1} fillOpacity="0.9" stroke="#fff" strokeWidth="2" />
        )}
        {meta.shape === 'crown' && (
          <path d="M8 35L12 15l12 9 12-9 4 20H8Z" fill={c1} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        )}
        {meta.shape === 'star' && (
          <polygon
            points="24,5 29.5,17.5 43,19 33,28 36,41 24,34 12,41 15,28 5,19 18.5,17.5"
            fill={c1}
            stroke="#fff"
            strokeWidth="1.8"
          />
        )}
        {meta.shape === 'bell' && (
          <path d="M24 8c-7 0-12 6-12 14v8l-4 4h32l-4-4v-8c0-8-5-14-12-14Zm-4 28a4 4 0 0 0 8 0" fill={c1} stroke="#fff" strokeWidth="2" />
        )}
        {meta.shape === 'orb' && (
          <>
            <circle cx="24" cy="24" r="15" fill={c1} fillOpacity="0.88" stroke="#fff" strokeWidth="2" />
            <circle cx="19" cy="19" r="4" fill="#fff" fillOpacity="0.55" />
          </>
        )}
      </svg>
      <span className="mt-1 text-[10px] font-extrabold uppercase tracking-[0.2em] text-white/85">
        {meta.label}
      </span>
    </div>
  );
}

function ArcadeIcon({ className, children }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export function PlinkoIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <path d="M32 12 9 49h46L32 12Z" fill="#25152e" stroke="#c084fc" strokeWidth="2" />
      <path d="m32 16-7 13 14 7 8 15" stroke="#f9a8d4" strokeWidth="2" strokeDasharray="2 4" />
      <g fill="#f5d0fe">
        <circle cx="32" cy="22" r="2" />
        <circle cx="26" cy="32" r="2" /><circle cx="38" cy="32" r="2" />
        <circle cx="20" cy="42" r="2" /><circle cx="32" cy="42" r="2" /><circle cx="44" cy="42" r="2" />
      </g>
      <path d="M9 49v7h46v-7M18 49v7m10-7v7m9-7v7m9-7v7" stroke="#c084fc" strokeWidth="2" />
      <circle cx="32" cy="10" r="5" fill="#fbbf24" stroke="#fef3c7" strokeWidth="2" />
    </ArcadeIcon>
  );
}

export function DragonTowerIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <path d="M14 56h36v-8h-5l-3-23 6-7V9h-8v6h-4V9h-8v6h-4V9h-8v9l6 7-3 23h-5v8Z" fill="#432018" stroke="#fdba74" strokeWidth="2.5" />
      <path d="M23 26h18m-20 13h22m-24 9h26m-13-1V32" stroke="#fdba74" strokeOpacity=".45" strokeWidth="2" />
      <path d="M33 22c4 5 5 8 3 12 3-1 5-3 5-5 3 5 1 13-7 14-7 1-12-4-11-9 1-4 5-7 6-10 1 2 2 4 1 6 3-2 4-5 3-8Z" fill="#fb7185" stroke="#fda4af" strokeWidth="1.5" />
      <path d="M33 34c5 4 2 8-1 8-4 0-4-5 1-8Z" fill="#fef3c7" />
    </ArcadeIcon>
  );
}

export function QueensCrownIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <path d="m9 23 12 9 11-17 11 17 12-9-5 24H14Z" fill="#532d10" stroke="#fbbf24" strokeWidth="2.5" />
      <path d="M14 47h36v6H14zM32 32l5 6-5 6-5-6Z" fill="#fde68a" stroke="#fbbf24" strokeWidth="2" />
      <g fill="#fef3c7"><circle cx="9" cy="20" r="3" /><circle cx="32" cy="11" r="4" /><circle cx="55" cy="20" r="3" /></g>
    </ArcadeIcon>
  );
}

export function TangoIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <circle cx="22" cy="30" r="8.5" fill="#fbbf24" stroke="#fef3c7" strokeWidth="2" />
      <path d="M22 14v4m0 24v4M6 30h4m24 0h4M11 19l3 3m16 16 3 3m0-22-3 3M14 38l-3 3" stroke="#fbbf24" strokeWidth="2" />
      <path d="M49 20a14 14 0 1 0 9 24c-11 1-17-12-9-24Z" fill="#a5b4fc" stroke="#e0e7ff" strokeWidth="2" />
    </ArcadeIcon>
  );
}

export function NonogramGridIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <rect x="12" y="12" width="42" height="42" rx="4" fill="#0b322e" stroke="#5eead4" strokeWidth="2" />
      <path d="M26 12v42m14-42v42M12 26h42M12 40h42" stroke="#5eead4" strokeOpacity=".55" strokeWidth="1.5" />
      <path d="M29 15h8v8h-8zM15 29h8v8h-8zM29 29h8v8h-8zM43 43h8v8h-8z" fill="#6ee7b7" />
      <path d="m44 30 6 6m0-6-6 6M16 44l6 6m0-6-6 6" stroke="#a7f3d0" strokeWidth="1.5" />
    </ArcadeIcon>
  );
}

export function ZipPathIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <rect x="11" y="11" width="42" height="42" rx="4" fill="#142b48" stroke="#93c5fd" strokeWidth="2" />
      <path d="M25 11v42m14-42v42M11 25h42M11 39h42" stroke="#93c5fd" strokeOpacity=".4" strokeWidth="1.5" />
      <path d="M18 46V18h28v14H32v14h14" stroke="#7dd3fc" strokeWidth="4" />
      <g fill="#dbeafe"><circle cx="18" cy="46" r="5" /><circle cx="46" cy="18" r="5" /><circle cx="46" cy="46" r="5" /></g>
    </ArcadeIcon>
  );
}

export function MemberStockVaultIcon({ className = 'h-10 w-10' }) {
  return (
    <ArcadeIcon className={className}>
      <rect x="9" y="11" width="46" height="43" rx="6" fill="#0d352d" stroke="#6ee7b7" strokeWidth="2.5" />
      <rect x="15" y="17" width="34" height="31" rx="3" stroke="#a7f3d0" strokeOpacity=".45" strokeWidth="2" />
      <path d="M20 56v-2m24 2v-2M15 24h-3m3 16h-3m8-1 8-9 6 3 8-10m0 0h-7m7 0v7" stroke="#a7f3d0" strokeWidth="2.5" />
      <circle cx="43" cy="41" r="2" fill="#fde68a" />
    </ArcadeIcon>
  );
}

const cardCrests = {
  S: ['#facc15', 'M20 37l-2-12 8 4 6-10 6 10 8-4-2 12H20Zm3 5h18'],
  A: ['#fb923c', 'M32 19l4 8 9 2-6 6 1 9-8-4-8 4 1-9-6-6 9-2Z'],
  B: ['#c084fc', 'M32 20l12 12-12 12-12-12Zm0 7 5 5-5 5-5-5Z'],
  C: ['#60a5fa', 'M21 42V30l11-11 11 11v12M26 42v-9l6-6 6 6v9'],
  D: ['#34d399', 'M32 20c0 7 11 9 11 16a7 7 0 0 1-11 6 7 7 0 0 1-11-6c0-7 11-9 11-16Z'],
  E: ['#94a3b8', 'M32 20v22M21 31h22m-18-7 14 14m0-14L25 38'],
  F: ['#d6a779', 'M32 21 44 39H20Zm0 9v4'],
  Z: ['#f472b6', 'M34 18 21 34h10l-1 12 13-17H33Z'],
};

export function HeraldicCardCrest({ tier = 'F', className = 'h-10 w-10' }) {
  const [color, charge] = Object.hasOwn(cardCrests, tier) ? cardCrests[tier] : cardCrests.F;
  return (
    <ArcadeIcon className={className}>
      <path d="M10 13 32 7l22 6v19c0 12-9 21-22 26-13-5-22-14-22-26Z" fill={color} fillOpacity=".19" stroke={color} strokeWidth="2.5" />
      <path d="m15 18 17-5 17 5v14c0 9-7 17-17 21-10-4-17-12-17-21Z" stroke={color} strokeOpacity=".5" strokeWidth="1.5" />
      <path d={charge} stroke={color} strokeWidth="2.5" />
    </ArcadeIcon>
  );
}
