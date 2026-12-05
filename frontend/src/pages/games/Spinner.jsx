import { useCallback, useEffect, useRef, useState } from 'react';
import { Coins, LoaderCircle, RotateCcw } from 'lucide-react';
import { API_BASE } from '../../api';
import RollingBalance from '../../components/RollingBalance';
import { ActionButton, PageFrame, PageHero, StatCard } from '../../components/ui/page';
import { useAuth } from '../../context/AuthContext';
import soundEngine from '../../utils/soundEngine';

const TIERS = [['spinner', 'Hourly'], ['spinner12', '12H'], ['spinnerDaily', 'Daily'], ['spinnerWeekly', 'Weekly']];
const COLORS = ['#37305b', '#55338b', '#7d2673', '#a22d52', '#ad462b', '#96641d', '#267456', '#126885', '#344ba5'];
const SPIN_MS = 4100;
const CENTER = 160;
const format = new Intl.NumberFormat();

function polar(angle, radius) {
  const radians = angle * Math.PI / 180;
  return [CENTER + radius * Math.sin(radians), CENTER - radius * Math.cos(radians)];
}

function wedgePath(index, arc) {
  const start = polar((index - 0.5) * arc, 137);
  const end = polar((index + 0.5) * arc, 137);
  return `M ${CENTER} ${CENTER} L ${start.join(' ')} A 137 137 0 ${arc > 180 ? 1 : 0} 1 ${end.join(' ')} Z`;
}

function countdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function Wheel({ options, rotor, winner, spinning }) {
  const arc = 360 / options.length;
  return (
    <svg viewBox="0 0 320 320" role="img" aria-label="Prize wheel" className="mx-auto w-full max-w-[27rem] overflow-visible drop-shadow-[0_0_36px_#a855f745]">
      <circle cx={CENTER} cy={CENTER} r="151" fill="#151023" stroke="#a78bfa" strokeWidth="2" />
      <circle cx={CENTER} cy={CENTER} r="140" fill="#21162d" stroke="#e9d5ff" strokeWidth="2" />
      <g ref={rotor} style={{ transformOrigin: '160px 160px' }}>
        {options.map((reward, i) => {
          const [x, y] = polar(i * arc, 100);
          return (
            <g key={i}>
              <path d={wedgePath(i, arc)} fill={COLORS[i % COLORS.length]} stroke={winner === i ? '#fef08a' : '#e9d5ff'} strokeWidth={winner === i ? 4 : 1} />
              <text x={x} y={y} transform={`rotate(${i * arc} ${x} ${y})`} textAnchor="middle" dominantBaseline="central"
                fill="white" fontSize="14" fontWeight="900">{format.format(reward)}</text>
            </g>
          );
        })}
      </g>
      {Array.from({ length: 36 }, (_, i) => {
        const [x, y] = polar(i * 10, 145);
        return <circle key={i} cx={x} cy={y} r="2.5" fill={i % 3 === 0 ? '#fde68a' : '#e9d5ff'}
          className={`drop-shadow-[0_0_4px_#e879f9] ${spinning ? 'motion-safe:animate-pulse' : ''}`}
          style={{ animationDelay: `${i * 36}ms` }} />;
      })}
      <circle cx={CENTER} cy={CENTER} r="22" fill="#241538" stroke="#e9d5ff" strokeWidth="2" />
      <path d="M160 148l12 12-12 12-12-12z" fill="#f5d0fe" />
      <path d="M146 1h28l-14 25z" fill="#fde68a" stroke="#fff7c2" strokeWidth="2" className="drop-shadow-[0_0_7px_#fde68a]" />
    </svg>
  );
}

export default function Spinner() {
  const { token, user, syncBalance } = useAuth();
  const [tier, setTier] = useState('spinner');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [spinError, setSpinError] = useState('');
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState({});
  const rotor = useRef(null);
  const animation = useRef(null);
  const rotation = useRef(0);
  const pending = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
      animation.current?.();
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setError('');
    fetch(`${API_BASE}/api/games/progress`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async res => {
      const data = await res.json();
      if (!res.ok || !TIERS.every(([id]) => {
        const { rewardOptions, weights } = data?.spinners?.[id] ?? {};
        return Array.isArray(rewardOptions) && rewardOptions.length > 0 && rewardOptions.every(Number.isFinite) &&
          Array.isArray(weights) && weights.length === rewardOptions.length &&
          weights.every(weight => Number.isFinite(weight) && weight >= 0) && weights.some(weight => weight > 0);
      })) {
        throw new Error(data?.message || 'Prize wheels are unavailable.');
      }
      if (!controller.signal.aborted) setProgress(data);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [reload, token]);

  const options = progress?.spinners?.[tier]?.rewardOptions;
  const result = results[tier];
  const remaining = Math.max(0, (Date.parse(progress?.cooldowns?.[tier]) || 0) - now);
  const turn = useCallback(degrees => {
    rotation.current = degrees;
    if (rotor.current) rotor.current.style.transform = `rotate(${degrees}deg)`;
  }, []);

  useEffect(() => {
    if (options) turn(result ? -result.wedgeIndex * 360 / options.length : 0);
  }, [options, result, turn]);

  function coast(wedgeIndex) {
    const arc = 360 / options.length;
    const start = rotation.current;
    const offset = ((-wedgeIndex * arc - start) % 360 + 360) % 360;
    const destination = start + 5 * 360 + offset;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      turn(destination);
      return Promise.resolve();
    }
    return new Promise(resolve => {
      let frame;
      let lastWedge = Math.floor((start + arc / 2) / arc);
      const began = performance.now();
      const finish = () => {
        cancelAnimationFrame(frame);
        animation.current = null;
        resolve();
      };
      const animate = time => {
        const t = Math.min(1, (time - began) / SPIN_MS);
        const degrees = start + (destination - start) * (1 - (1 - t) ** 3);
        turn(degrees);
        const index = Math.floor((degrees + arc / 2) / arc);
        if (index !== lastWedge) {
          soundEngine.tick(1 - 0.42 * t);
          lastWedge = index;
        }
        if (t < 1) frame = requestAnimationFrame(animate);
        else finish();
      };
      animation.current = finish;
      frame = requestAnimationFrame(animate);
    });
  }

  async function spin() {
    if (pending.current || remaining || !options || error) return;
    pending.current = true;
    setBusy(true);
    setSpinError('');
    soundEngine.tap();
    try {
      const res = await fetch(`${API_BASE}/api/games/${tier}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not spin the wheel.');
      syncBalance(data.balance);
      if (!mounted.current) return;
      setProgress(previous => ({ ...previous, cooldowns: { ...previous.cooldowns, [tier]: data.nextSpin } }));
      await coast(data.wedgeIndex);
      if (!mounted.current) return;
      setResults(previous => ({ ...previous, [tier]: data }));
      if (data.reward > 0) soundEngine.win(data.reward >= options.at(-1));
      else soundEngine.slam();
    } catch (failure) {
      if (!mounted.current) return;
      setSpinError(failure.message);
      setReload(value => value + 1);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <PageFrame className="bg-[radial-gradient(ellipse_at_top,#28173e,#0a0d1b_65%)]">
      <PageHero title="Prize Wheel" actions={<StatCard label="Balance" value={<RollingBalance value={user?.balance} />} tone="text-amber-100" />} />
      <section className="glass-card mx-auto max-w-2xl space-y-5 p-4 sm:p-7">
        <nav aria-label="Wheel tier" className="grid grid-cols-4 gap-1 rounded-xl bg-black/30 p-1">
          {TIERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tier === id} disabled={busy} onClick={() => { setTier(id); setSpinError(''); }}
              className={`rounded-lg py-2 text-sm font-bold ${tier === id ? 'bg-fuchsia-400/20 text-fuchsia-100' : 'text-slate-300 enabled:hover:bg-white/10'}`}>
              {label}
            </button>
          ))}
        </nav>
        {error ? (
          <div className="flex items-center justify-between gap-3 text-rose-200">
            <p role="alert">{error}</p>
            <ActionButton title="Retry" aria-label="Retry loading prize wheels" onClick={() => setReload(value => value + 1)}><RotateCcw size={18} /></ActionButton>
          </div>
        ) : !options ? <p role="status" className="py-10 text-center">Loading prize wheels…</p> : (
          <>
            <Wheel options={options} rotor={rotor} winner={busy ? null : result?.wedgeIndex} spinning={busy} />
            <div className="grid place-items-center gap-2">
              <ActionButton variant="cyan" aria-label="Spin prize wheel" title="Spin prize wheel" onClick={spin} disabled={busy || remaining > 0} className="min-h-12 min-w-24">
                {busy ? <LoaderCircle className="mx-auto motion-safe:animate-spin" size={23} /> : <RotateCcw className="mx-auto" size={23} />}
              </ActionButton>
              {remaining > 0 && !busy && <p className="text-sm text-slate-300">Next spin in <b className="font-mono tabular-nums">{countdown(remaining)}</b></p>}
              {spinError && <p role="alert" className="text-rose-200">{spinError}</p>}
              {result && !busy && <div role="status" className="mt-1 text-center motion-safe:animate-bam-slam">
                <p className="flex items-center justify-center gap-2 text-xl font-black text-amber-100"><Coins size={21} /> +{format.format(result.reward)} coins</p>
                {result.boostedProfit > 0 && <p className="text-sm text-fuchsia-100">{format.format(result.baseReward)} base + {format.format(result.boostedProfit)} boost</p>}
              </div>}
            </div>
            <details className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">Prize odds</summary>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
                {options.map((reward, i) => {
                  const weights = progress.spinners[tier].weights;
                  const probability = weights[i] / weights.reduce((total, weight) => total + weight, 0);
                  return <div key={i} className="rounded-md bg-white/5 p-2"><dt>{format.format(reward)}</dt><dd className="text-slate-300">{(probability * 100).toFixed(1)}%</dd></div>;
                })}
              </dl>
            </details>
          </>
        )}
      </section>
    </PageFrame>
  );
}
