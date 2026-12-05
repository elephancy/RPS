import React, { useEffect, useRef, useState } from 'react';

export default function RollingBalance({ value = 0, suffix = 'coins', className = '', compact = false }) {
  const target = Math.max(0, Math.round(Number(value) || 0));
  const [display, setDisplay] = useState(target);
  const [deltaPopup, setDeltaPopup] = useState(null);
  const prevRef = useRef(target);
  const rafRef = useRef(null);
  const popupTimerRef = useRef(null);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === target) return;

    const diff = target - startVal;
    prevRef.current = target;

    if (Math.abs(diff) > 0) {
      setDeltaPopup({ diff, key: Date.now() });
      clearTimeout(popupTimerRef.current);
      popupTimerRef.current = setTimeout(() => setDeltaPopup(null), 1150);
    }

    const duration = Math.min(520, Math.max(220, Math.abs(diff) > 1000 ? 480 : 300));
    const startedAt = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + diff * eased));
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setDisplay(target);
      }
    };

    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [target]);

  useEffect(() => () => clearTimeout(popupTimerRef.current), []);

  const formatted = compact && display >= 100000
    ? `${(display / 1000).toFixed(1)}k`
    : display.toLocaleString();

  return (
    <span className={`relative inline-flex items-baseline gap-1.5 tabular-nums ${className}`}>
      <span className="font-extrabold tracking-tight">{formatted}</span>
      {suffix ? <span className="text-[11px] font-semibold opacity-70">{suffix}</span> : null}
      {deltaPopup && (
        <span
          key={deltaPopup.key}
          className={`pointer-events-none absolute -top-5 right-0 whitespace-nowrap text-xs font-black animate-coin-delta ${
            deltaPopup.diff > 0 ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          {deltaPopup.diff > 0 ? `+${deltaPopup.diff.toLocaleString()}` : deltaPopup.diff.toLocaleString()}
        </span>
      )}
    </span>
  );
}
