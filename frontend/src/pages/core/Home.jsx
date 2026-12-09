import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowUpRight, BarChart3, BriefcaseBusiness, CheckSquare, CircleDollarSign,
  Crown, Dice5, Gamepad2, LayoutDashboard, Play, Sparkles, Trophy,
} from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { PageFrame } from '../../components/ui/page';
import { MemberStockVaultIcon } from '../../components/SvgSymbols';
import { homeFeatureRoutes } from '../../config/appRoutes.mjs';
import { CairoCountdown, getReactionStandings, HotStreak, ReactionName, useReactionBoard } from '../features/Leaderboard';

const reactionLink = '/reactions';
const features = {
  '/bets': [CircleDollarSign, 'Pick a winner in Daily Group Markets.'],
  '/games': [Gamepad2, 'Play Casino, Minefield, visual puzzles, and RPS.'],
  '/store': [Sparkles, 'Shop for boosts and power-ups.'],
  '/economy': [MemberStockVaultIcon, 'Open Member Stock packs and the Vault.'],
  '/market': [BarChart3, 'Trade member stocks, crypto, and more.'],
  '/services': [BriefcaseBusiness, 'Browse player services and paid requests.'],
  '/tasks': [CheckSquare, 'Claim rewards from daily and weekly objectives.'],
  '/leaderboard': [Trophy, 'See player, group reaction, and arcade standings.'],
};
const activityLabels = {
  big_win: 'Big win',
  reaction_crown: 'Reaction crown',
  bet_opened: 'New bet',
  bet_settled: 'Bet settled',
  raid_win: 'Raid win',
  market_move: 'Market move',
  bailout: 'Bailout',
};
const activityTime = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Africa/Cairo',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function useActivityFeed(token) {
  const [feed, setFeed] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const res = await fetch(API_BASE + '/api/user/feed', {
          headers: token ? { Authorization: 'Bearer ' + token } : undefined,
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Feed unavailable');
        const data = await res.json();
        if (!controller.signal.aborted) setFeed({ token, data });
      } catch {
        if (!controller.signal.aborted) setFeed(previous => previous?.token === token ? previous : { token, data: null });
      }
    }

    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [token]);

  return feed && feed.token === token ? feed.data : null;
}

export function ActivityTicker({ feed, compact = false }) {
  const items = (feed?.items ?? []).slice(0, 8);
  return (
    <section className="glass-card min-w-0 p-4" aria-label="Live activity ticker">
      <h2 className="mb-3 flex items-center gap-2 font-bold text-white">
        <Activity size={18} className="text-emerald-300" aria-hidden="true" /> Live Activity Ticker
      </h2>
      {items.length ? (
        <ul className={compact ? 'flex gap-2 overflow-x-auto pb-2' : 'flex snap-x gap-2 overflow-x-auto pb-2'}>
          {items.map((item, index) => {
            const type = activityLabels[item.type] || 'Activity';
            const time = Date.parse(item.createdAt);
            return (
              <li key={item._id ?? index} className={(compact ? 'w-48' : 'w-60') + ' shrink-0 snap-start rounded-xl border border-white/10 bg-white/5 px-3 py-2'}>
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px]">
                  <span className="font-bold text-emerald-200">{type}</span>
                  {Number.isFinite(time) && <time dateTime={item.createdAt} className="text-white/55" title="Cairo time">{activityTime.format(time)}</time>}
                </div>
                <p className="mt-1 break-words text-sm font-semibold text-white/95">{item.title || type}</p>
                {(item.actor || item.amount > 0) && (
                  <p className="break-words text-xs text-white/70">
                    {[item.actor, item.amount > 0 && Number(item.amount).toLocaleString() + ' coins', item.multiplier > 0 && item.multiplier + '×'].filter(Boolean).join(' · ')}
                  </p>
                )}
                {item.detail && <p className="mt-0.5 break-words text-xs text-white/60">{item.detail}</p>}
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-white/65">{feed ? 'No recent activity yet.' : 'Live activity is currently unavailable.'}</p>}
    </section>
  );
}

export default function Home() {
  const { token } = useAuth();
  const [topUsers, setTopUsers] = useState(null);
  const { data: reactions, loading: reactionsLoading } = useReactionBoard();
  const feed = useActivityFeed(token);
  const crown = getReactionStandings(reactions)[0];
  const topMessage = reactions?.topMessagesToday?.[0];
  const prizePool = reactions?.dailyPrizes?.reduce((total, prize) => total + Number(prize), 0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(API_BASE + '/api/leaderboard/users?sort=balance&scope=humans', { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error('Player board unavailable');
        return res.json();
      })
      .then(players => {
        if (!controller.signal.aborted) setTopUsers(players.filter(player => !player.isBot).slice(0, 5));
      })
      .catch(() => {
        if (!controller.signal.aborted) setTopUsers([]);
      });
    return () => controller.abort();
  }, []);

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(ellipse_at_top_left,#233b2f_0%,#111d18_42%,#0a1110_85%)]">
      <section className="grid items-center gap-6 py-6 lg:grid-cols-[1.15fr_.85fr] lg:py-10">
        <div>
          <h1 className="max-w-3xl text-4xl font-black leading-[1.03] tracking-tight sm:text-6xl">
            Play the arcade.<br className="hidden sm:block" /> Trade Member Stocks.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-white/70 sm:text-lg">
            Cash out on the Casino Floor, solve a visual puzzle, or trade shares in your favorite group members.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/games" className="inline-flex items-center gap-2 rounded-xl border border-amber-100/50 bg-amber-300 px-5 py-3 text-sm font-black text-amber-950 transition-colors hover:bg-amber-200"><Play size={16} fill="currentColor" aria-hidden="true" /> Play arcade</Link>
            <Link to="/dashboard" className="btn-secondary inline-flex items-center gap-2 px-5 py-3 text-sm"><LayoutDashboard size={16} aria-hidden="true" /> Dashboard</Link>
          </div>
        </div>

        <section className="glass-card-strong min-w-0 p-4 sm:p-5" aria-labelledby="home-crown">
          <div className="rounded-2xl border border-amber-300/25 bg-[radial-gradient(circle_at_top_left,#f59e0b22,transparent_80%)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="home-crown" className="flex items-center gap-2 font-bold text-amber-100"><Crown size={18} aria-hidden="true" /> Group Reaction Crown</h2>
              <Link to={reactionLink} className="inline-flex items-center gap-1 text-xs font-semibold text-amber-200 hover:underline">Open board <ArrowUpRight size={13} aria-hidden="true" /></Link>
            </div>
            {crown && Number(crown.todayReacts) > 0 ? (
              <div className="my-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-100/70">Today’s #1</p>
                <p className="break-words text-2xl font-black"><ReactionName entry={crown} rank={1} /></p>
                <p className="text-sm text-white/70">{Number(crown.todayReacts).toLocaleString()} reactions</p>
              </div>
            ) : (
              <p className="my-4 text-sm text-white/70">{reactions ? 'The crown is open. No reactions today yet.' : reactionsLoading ? 'Loading today’s crown…' : 'Today’s crown is currently unavailable.'}</p>
            )}
            {topMessage && (
              <p className="mb-4 break-words rounded-xl border border-amber-200/15 bg-black/20 px-3 py-2.5 text-sm text-white/75">
                <span className="font-semibold text-amber-100"><ReactionName entry={topMessage} rank={1} /></span>: {topMessage.snippet} {'\u00b7'} {Number(topMessage.reacts ?? 0).toLocaleString()} reacts
              </p>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75">
              {prizePool != null && <span><strong className="text-amber-100">{prizePool.toLocaleString()} coins</strong> daily prize pool</span>}
              {reactions?.nextResetAt && <CairoCountdown nextResetAt={reactions.nextResetAt} />}
            </div>
          </div>
          <Link to="/bets" className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:border-amber-200/40">
            <Dice5 size={17} className="text-amber-200" aria-hidden="true" /> Daily Group Markets
            <ArrowUpRight size={15} className="ml-auto text-amber-200" aria-hidden="true" />
          </Link>
        </section>
      </section>

      <ActivityTicker feed={feed} />

      <section className="mt-6 grid items-start gap-5 lg:grid-cols-[1fr_.7fr]">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {homeFeatureRoutes.map(route => {
            const [Icon, description] = features[route.path];
            return (
              <Link key={route.path} to={route.path} className="glass-card flex gap-3 p-3 transition-colors hover:border-pink-200/35">
                <Icon size={19} className="mt-0.5 size-[19px] shrink-0 text-pink-200" aria-hidden="true" />
                <div>
                  <h2 className="font-bold">{route.label}</h2>
                  <p className="mt-0.5 text-sm text-white/65">{description}</p>
                </div>
              </Link>
            );
          })}
        </div>
        <section className="glass-card p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-black">Top Players</h2>
            <Link to="/leaderboard" className="inline-flex items-center gap-1 text-sm font-semibold text-cyan-100 hover:underline">Full leaderboard <ArrowUpRight size={13} aria-hidden="true" /></Link>
          </div>
          {topUsers?.length ? (
            <ol className="divide-y divide-white/10">
              {topUsers.map((player, index) => (
                <li key={player._id ?? player.username} className="flex items-center gap-2 py-2.5">
                  <span className="w-4 shrink-0 text-right text-xs text-white/60">{index + 1}</span>
                  <img
                    src={player.profileImage ? (player.profileImage.startsWith('http') ? player.profileImage : API_BASE + player.profileImage) : '/assets/avatars/default-avatar.ico'}
                    onError={event => {
                      if (!event.currentTarget.src.endsWith('/assets/avatars/default-avatar.ico')) event.currentTarget.src = '/assets/avatars/default-avatar.ico';
                    }}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/10"
                  />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                    <Link to={'/profile/' + encodeURIComponent(player.username)} className="max-w-full truncate text-sm font-bold hover:underline">{player.username}</Link>
                    <HotStreak value={player.winStreak} />
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-amber-100">{Number(player.balance ?? 0).toLocaleString()} coins</span>
                </li>
              ))}
            </ol>
          ) : <p className="py-2 text-sm text-white/65">{topUsers ? 'No player standings available.' : 'Loading player standings…'}</p>}
        </section>
      </section>
    </PageFrame>
  );
}
