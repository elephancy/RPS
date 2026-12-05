import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownUp, ArrowRight, ChartNoAxesCombined, CircleDot, Clock3,
  Coins, Crown, Dices, Flag, Gamepad2, Layers, Play, Spade,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../api';
import { PageFrame } from '../../components/ui/page';
import {
  DragonTowerIcon, MemberStockVaultIcon, MineGemIcon, NonogramGridIcon, PlinkoIcon,
  QueensCrownIcon, RpsMoveIcon, TangoIcon, ZipPathIcon,
} from '../../components/SvgSymbols';

const featured = [
  { id: 'crash', name: 'Crash', icon: ChartNoAxesCombined, risk: 'High volatility', max: '50×', tone: 'border-rose-300/30 bg-rose-950/45 text-rose-200' },
  { id: 'plinko', name: 'Plinko', icon: PlinkoIcon, risk: 'Adjustable risk', max: '110×', tone: 'border-fuchsia-300/30 bg-fuchsia-950/45 text-fuchsia-200' },
  { id: 'tower', name: 'Dragon Tower', icon: DragonTowerIcon, risk: 'Adjustable risk', max: '248.32×', tone: 'border-orange-300/30 bg-orange-950/45 text-orange-200' },
];

const classics = [
  ['blackjack', 'Blackjack', Spade],
  ['roulette', 'Roulette', CircleDot],
  ['slots', 'Slots', Layers],
  ['coin-flip', 'Coin Flip', Coins],
  ['higher-lower', 'Higher / Lower', ArrowDownUp],
  ['dice-duel', 'Dice Duel', Dices],
  ['bot-race', 'Bot Race', Flag],
];

const puzzles = [
  ['Queens', QueensCrownIcon],
  ['Nonogram', NonogramGridIcon],
  ['Tango', TangoIcon],
  ['Zip', ZipPathIcon],
];

const cardStyle = 'group flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#141918] p-4 text-white transition-colors hover:border-amber-300/45 hover:bg-[#1c2320] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 sm:p-5';
const pillStyle = 'rounded-md bg-black/35 px-1.5 py-1 text-[11px] font-semibold leading-tight';

function LobbyCard({ to, title, description, icon: Icon, note, children }) {
  return (
    <Link to={to} className={cardStyle}>
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-12 place-items-center rounded-lg border border-white/10 bg-black/30 text-amber-200">
          <Icon className="size-8" aria-hidden="true" />
        </span>
        <ArrowRight size={19} className="mt-1 shrink-0 text-white/50 group-hover:text-amber-200" aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-xl font-black leading-tight">{title}</h2>
        <p className="mt-1 text-sm text-white/65">{description}</p>
      </div>
      {note && <span className={pillStyle + ' self-start text-amber-100'}>{note}</span>}
      {children}
    </Link>
  );
}

function RpsBadge({ className }) {
  return <RpsMoveIcon move="scissors" className={className} />;
}

export default function Games() {
  const { token } = useAuth();
  const [spinnerStatus, setSpinnerStatus] = useState(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch(API_BASE + '/api/games/progress', {
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal,
    })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!controller.signal.aborted) setSpinnerStatus({ token, ready: data?.readySpinners });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [token]);

  const readySpinners = spinnerStatus?.token === token ? spinnerStatus?.ready : 0;

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(ellipse_at_top,#21362c_0%,#101b17_44%,#0a1110_85%)]">
      <div className="mx-auto max-w-6xl space-y-4 py-5 sm:py-8">
        <header className="flex items-center gap-3 sm:gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-amber-200/35 bg-amber-300/15 text-amber-200 sm:size-14">
            <Gamepad2 size={27} aria-hidden="true" />
          </span>
          <h1 className="text-4xl font-black tracking-tight sm:text-5xl">Arcade Lobby</h1>
        </header>

        <section className="rounded-2xl border border-amber-200/25 bg-[#111918] p-3 shadow-[0_7px_0_#080d0c] sm:p-5" aria-labelledby="casino-floor">
          <h2 id="casino-floor" className="mb-3 flex items-center gap-2 text-2xl font-black text-amber-100">
            <Spade size={18} aria-hidden="true" /> Casino Floor
          </h2>
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
            {featured.map(({ id, name, icon: Icon, risk, max, tone }) => (
              <Link key={id} to={'/games/casino?game=' + id} className={
                'group flex min-w-0 items-center gap-2 rounded-xl border p-2.5 transition hover:brightness-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 sm:flex-wrap sm:p-4 lg:flex-nowrap ' + tone
              }>
                <Icon className="size-10 shrink-0 sm:size-12" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-black text-white sm:text-lg">{name}</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span className={pillStyle}>{risk}</span>
                    <span className={pillStyle}>{max} max</span>
                  </div>
                </div>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 transition group-hover:bg-white/20">
                  <Play size={13} fill="currentColor" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {classics.map(([id, name, Icon]) => (
              <Link key={id} to={'/games/casino?game=' + id} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-sm font-semibold text-white/85 transition-colors hover:border-amber-200/40 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200">
                <Icon size={15} className="text-amber-200" aria-hidden="true" /> {name}
              </Link>
            ))}
          </div>
        </section>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <LobbyCard to="/games/minefield" title="Minefield" description="Find gems. Climb the ladder. Cash out." icon={MineGemIcon} note="3×3 / 5×5 / 7×7" />
          <LobbyCard to="/games/puzzle-rush" title="Infinite Visual Puzzles" description="Four endless touch boards." icon={QueensCrownIcon}>
            <ul className="flex flex-wrap gap-2 text-xs text-white/75">
              {puzzles.map(([name, Icon]) => (
                <li key={name} className="flex items-center gap-0.5">
                  <Icon className="size-5" />{name}
                </li>
              ))}
            </ul>
          </LobbyCard>
          <LobbyCard to="/games/spinner" title="Prize Wheel Spinners" description="Four wheels with their own rewards and cooldowns." icon={Clock3} note={readySpinners > 0 ? readySpinners + ' ready to spin' : '1h · 12h · Daily · Weekly'} />
          <LobbyCard to="/games/rps" title="RPS Duels" description="Play against bots or send a player invite." icon={RpsBadge} />
          <LobbyCard to="/economy" title="Member Stock Packs & Vault" description="Rip packs for cards and live stock drops." icon={MemberStockVaultIcon} />
          <LobbyCard to="/bets" title="Bets & Daily Group Markets" description="Make a pick on the next Reaction Crown." icon={Crown} />
        </div>
      </div>
    </PageFrame>
  );
}
