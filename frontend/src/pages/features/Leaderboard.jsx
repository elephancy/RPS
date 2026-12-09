import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Crown, Flame, RefreshCw, Trophy } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { getImageUrl } from '../../utils/getImageUrl';
import { PageFrame } from '../../components/ui/page';

const tabs = [
  ['players', 'Players'],
  ['reactions', 'Group Reactions'],
  ['arcade', 'Arcade Boards'],
];
const scopes = [['humans', 'Humans'], ['all', 'All'], ['bots', 'Bots']];
const periods = [['todayReacts', 'Today (Cairo)'], ['allTimeReacts', 'All-Time']];
const reactionEndpoint = '/api/group-reacts/leaderboard';

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString();
}

function Pills({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={'rounded-full border px-3 py-2 text-sm font-bold transition-colors ' +
            (id === value ? 'border-cyan-200/30 bg-cyan-300/15 text-cyan-50' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white')}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function BoardTable({ headers, children }) {
  return (
    <div className="glass-card overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="bg-white/[0.065] text-xs font-semibold uppercase tracking-wide text-cyan-100/85">
          <tr>{headers.map(header => <th scope="col" key={header} className="px-4 py-3">{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-white/10 [&_td]:px-4 [&_td]:py-3">{children}</tbody>
      </table>
    </div>
  );
}

function BoardMessage({ children }) {
  return <p role="status" className="glass-card p-5 text-sm text-white/65">{children}</p>;
}

function useBoard(endpoint, token) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(API_BASE + endpoint, {
      signal: controller.signal,
      headers: token ? { Authorization: 'Bearer ' + token } : undefined,
    })
      .then(res => {
        if (!res.ok) throw new Error('Board unavailable');
        return res.json();
      })
      .then(data => {
        if (!controller.signal.aborted) setResult({ endpoint, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ endpoint, error: true });
      });
    return () => controller.abort();
  }, [endpoint, token]);

  return result?.endpoint === endpoint ? result : null;
}

export function useReactionBoard() {
  const [data, setData] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const request = useRef(null);
  const hasData = useRef(false);

  const refresh = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    if (request.current) {
      if (silent) return;
      request.current.abort();
    }
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await fetch(API_BASE + reactionEndpoint, { signal: controller.signal });
      if (!res.ok) throw new Error('Reaction board unavailable');
      const next = await res.json();
      if (!Array.isArray(next?.entries)) throw new Error('Invalid reaction board');
      if (!controller.signal.aborted) {
        hasData.current = true;
        setData(next);
        setUpdatedAt(Date.now());
        setError(false);
      }
    } catch {
      if (!controller.signal.aborted && (!silent || !hasData.current)) setError(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let timer;
    const startPolling = () => {
      timer = setInterval(() => {
        if (document.visibilityState === 'visible') refresh({ silent: true });
      }, 1_000);
    };
    if (document.visibilityState === 'visible') {
      refresh();
      startPolling();
    }
    const onVisibility = () => {
      clearInterval(timer);
      if (document.visibilityState === 'visible') {
        refresh({ silent: true });
        startPolling();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);

  return { data, updatedAt, loading, error, refresh };
}

export function getReactionStandings(data, field = 'todayReacts') {
  const rankField = field === 'todayReacts' ? 'rankToday' : 'rankAllTime';
  const sorted = (data?.entries ?? [])
    .filter(entry => entry.visible !== false)
    .sort((a, b) => (
      (b[field] ?? 0) - (a[field] ?? 0) ||
      String(a.participantKey ?? '').localeCompare(String(b.participantKey ?? ''), 'en')
    ));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (!index || (entry[field] ?? 0) !== (sorted[index - 1][field] ?? 0)) rank = index + 1;
    return { ...entry, rank: entry[rankField] ?? rank };
  });
}

export function ReactionName({ entry, rank }) {
  const name = entry.displayName || entry.linkedUsername || 'Member #' + rank;
  return entry.linkedUsername ? (
    <Link className="hover:underline focus-visible:underline" to={'/profile/' + encodeURIComponent(entry.linkedUsername)}>{name}</Link>
  ) : name;
}

function useClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function CairoCountdown({ nextResetAt }) {
  const now = useClock();
  const reset = Date.parse(nextResetAt);
  if (!Number.isFinite(reset)) return null;
  const seconds = Math.max(0, Math.ceil((reset - now) / 1000));
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return <span className="tabular-nums">Cairo reset in {parts.map(unit => String(unit).padStart(2, '0')).join(':')}</span>;
}

function UpdatedAge({ timestamp }) {
  const now = useClock();
  return <span className="tabular-nums">Updated {Math.max(0, Math.floor((now - timestamp) / 1000))}s ago</span>;
}

export function HotStreak({ value }) {
  if ((value || 0) < 3) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-300/25 bg-orange-400/10 px-2 py-0.5 text-[10px] font-black text-orange-200">
      <Flame size={11} aria-hidden="true" /> HOT x{value}
    </span>
  );
}

function PlayerBoard({ scope, setScope, sort, setSort }) {
  const result = useBoard('/api/leaderboard/users?sort=' + sort + '&scope=' + scope);
  const players = Array.isArray(result?.data) ? result.data.filter(player => {
    if (scope === 'humans') return !player.isBot;
    if (scope === 'bots') return player.isBot;
    return true;
  }) : [];

  return (
    <section className="space-y-4" aria-label="Player standings">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pills label="Player scope" options={scopes} value={scope} onChange={setScope} />
        <select
          aria-label="Sort players"
          value={sort}
          onChange={event => setSort(event.target.value)}
          className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
        >
          <option value="balance">Sort by balance</option>
          <option value="wins">Sort by wins</option>
          <option value="achievements">Sort by achievements</option>
        </select>
      </div>
      {!result ? <BoardMessage>Loading player standings…</BoardMessage> :
        result.error ? <BoardMessage>Player standings are temporarily unavailable.</BoardMessage> :
        !players.length ? <BoardMessage>No players in this scope yet.</BoardMessage> : (
          <BoardTable headers={['Rank', 'Player', 'Balance', 'Wins', 'Achievements']}>
            {players.map((player, index) => (
              <tr key={player._id ?? player.username} className="hover:bg-white/5">
                <td className="font-bold text-white/65">{index + 1}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <img src={getImageUrl(player.profileImage)} alt="" className="h-8 w-8 rounded-full object-cover" loading="lazy" />
                    <Link to={'/profile/' + encodeURIComponent(player.username)} className="font-semibold hover:underline">{player.username}</Link>
                    {player.isBot && <span className="rounded-full border border-indigo-300/25 bg-indigo-400/10 px-2 py-0.5 text-[10px] font-black text-indigo-200">BOT</span>}
                    <HotStreak value={player.winStreak} />
                  </div>
                </td>
                <td className="tabular-nums text-amber-100">{formatNumber(player.balance)} coins</td>
                <td className="tabular-nums">{formatNumber(player.betsWon)}</td>
                <td className="tabular-nums">{player.achievementsCount ?? player.achievements?.length ?? 0}</td>
              </tr>
            ))}
          </BoardTable>
        )}
    </section>
  );
}

function ReactionBoard({ isGuest }) {
  const { data, updatedAt, loading, error, refresh } = useReactionBoard();
  const [period, setPeriod] = useState('todayReacts');
  const standings = getReactionStandings(data, period);
  const payout = data?.yesterdayPayout;
  const winners = payout?.winners ?? [];
  const podium = standings.filter(entry => entry.rank <= 3).slice(0, 3);
  const prizes = data?.dailyPrizes ?? [];
  const topMessages = (period === 'todayReacts' ? data?.topMessagesToday : data?.topMessagesAllTime) ?? [];
  const podiumStyles = ['border-amber-300/25 text-amber-100', 'border-cyan-300/25 text-cyan-100', 'border-orange-300/25 text-orange-100'];

  return (
    <section aria-label="Group reaction standings" className="space-y-4">
      {isGuest && (
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 border-cyan-200/20 bg-cyan-400/10 px-4 py-3 text-sm">
          <span className="text-white/85">Viewing live group reaction standings. Create an account to link your profile and earn daily Cairo coin prizes.</span>
          <Link to="/register" className="btn-primary shrink-0 px-4 py-1.5 text-xs font-bold">Join RPS</Link>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pills label="Reaction ranking period" options={periods} value={period} onChange={setPeriod} />
        <button type="button" onClick={() => refresh()} disabled={loading} aria-label="Reload reaction standings" title="Reload reaction standings"
          className="btn-secondary inline-flex items-center px-3 py-2 disabled:opacity-50">
          <RefreshCw size={17} className={loading ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-white/65">
        {updatedAt > 0 && <UpdatedAge timestamp={updatedAt} />}
        {data?.nextResetAt && <CairoCountdown nextResetAt={data.nextResetAt} />}
      </div>
      {error && <BoardMessage>{data ? 'Refresh failed. Showing the last loaded standings.' : 'The reaction board is temporarily unavailable.'}</BoardMessage>}
      {!data && !error && <BoardMessage>Loading the reaction board…</BoardMessage>}
      {data && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="glass-card p-4">
              <h2 className="flex items-center gap-2 font-bold text-amber-100"><Crown size={18} aria-hidden="true" /> Yesterday’s Crown</h2>
              {payout?.dateKey && <p className="text-xs text-white/60">Latest payout · {payout.dateKey}</p>}
              {winners.length ? (
                <ul className="mt-2 space-y-1 text-sm">
                  {winners.map((winner, index) => (
                    <li key={winner.participantKey ?? index} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-semibold"><span className="mr-2 text-amber-100">#{winner.rank ?? index + 1}</span><ReactionName entry={winner} rank={index + 1} /></span>
                      <span className="text-white/65">{formatNumber(winner.reacts)} reacts · {formatNumber(winner.coinsAwarded)} coins{winner.paid === false ? ' unpaid' : ' awarded'}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-sm text-white/65">No crown has been recorded for yesterday.</p>}
            </section>
            <section className="glass-card p-4">
              <h2 className="font-bold text-emerald-100">Today’s prizes</h2>
              {prizes.length ? (
                <ol className="mt-2 grid grid-cols-3 gap-2">
                  {prizes.slice(0, 3).map((coins, index) => (
                    <li key={index} className="rounded-xl bg-emerald-300/5 p-2 text-sm">
                      <span className="mr-2 text-white/60">#{index + 1}</span>
                      <span className="font-bold tabular-nums text-emerald-100">{formatNumber(coins)} <span className="text-xs">coins</span></span>
                    </li>
                  ))}
                </ol>
              ) : <p className="mt-2 text-sm text-white/65">Today’s prizes are unavailable.</p>}
            </section>
          </div>
          {topMessages.length ? (
            <section className="glass-card overflow-hidden p-4 sm:p-5" aria-labelledby="top-reacted-messages">
              <h2 id="top-reacted-messages" className="mb-3 flex items-center gap-2 font-bold text-cyan-100"><Flame size={18} aria-hidden="true" /> Top Reacted Messages</h2>
              <ul className="divide-y divide-white/10">
                {topMessages.map((message, index) => (
                  <li key={message.messageKey ?? message._id ?? index} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <p className="min-w-0 break-words text-sm text-white/75">
                      <span className="font-bold text-white"><ReactionName entry={message} rank={index + 1} /></span>: {message.snippet}
                    </p>
                    <span className="shrink-0 rounded-full border border-cyan-200/20 bg-cyan-300/10 px-2.5 py-1 text-xs font-bold tabular-nums text-cyan-100">{formatNumber(message.reacts)} reacts</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : <p className="px-1 text-xs text-white/50">Top reacted message teasers will appear here as reactions roll in.</p>}
          {standings.length ? (
            <>
              <ol aria-label="Reaction podium" className="grid gap-2 sm:grid-cols-3">
                {podium.map((entry, index) => (
                  <li key={entry.participantKey ?? entry._id ?? index} className={'min-w-0 rounded-2xl border bg-white/5 p-4 ' + podiumStyles[entry.rank - 1]}>
                    <span className="flex items-center gap-2 text-xs font-bold"><Trophy size={15} aria-hidden="true" /> #{entry.rank}</span>
                    <div className="mt-1 break-words text-lg font-black"><ReactionName entry={entry} rank={index + 1} /></div>
                    <div className="mt-1 text-sm tabular-nums text-white/70">{formatNumber(entry[period])} reacts</div>
                  </li>
                ))}
              </ol>
              <BoardTable headers={['Rank', 'Member', 'Today (Cairo)', 'All-Time']}>
                {standings.map((entry, index) => (
                  <tr key={entry.participantKey ?? entry._id ?? index} className="hover:bg-white/5">
                    <td className="text-white/65">{entry.rank}</td>
                    <td className="font-semibold"><ReactionName entry={entry} rank={index + 1} /></td>
                    <td className={'tabular-nums ' + (period === 'todayReacts' ? 'font-bold text-cyan-100' : 'text-white/65')}>{formatNumber(entry.todayReacts)}</td>
                    <td className={'tabular-nums ' + (period === 'allTimeReacts' ? 'font-bold text-cyan-100' : 'text-white/65')}>{formatNumber(entry.allTimeReacts)}</td>
                  </tr>
                ))}
              </BoardTable>
            </>
          ) : <BoardMessage>No visible participants yet.</BoardMessage>}
        </>
      )}
    </section>
  );
}

function ArcadeBoards() {
  const { token } = useAuth();
  const result = useBoard('/api/games/leaderboard', token);
  if (!result) return <BoardMessage>Loading arcade standings…</BoardMessage>;
  if (result.error) return <BoardMessage>Arcade standings are temporarily unavailable.</BoardMessage>;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[
        { title: 'RPS', players: result.data?.rps, headers: ['Rank', 'Player', 'Wins', 'Games'] },
        { title: 'Puzzle Rush', players: result.data?.puzzleRush, headers: ['Rank', 'Player', 'Solves'] },
      ].map(({ title, players, headers }) => (
        <section key={title} className="min-w-0 space-y-3">
          <h2 className="text-xl font-black">{title}</h2>
          {players?.length ? (
            <BoardTable headers={headers}>
              {players.map((player, index) => (
                <tr key={player.username}>
                  <td>{index + 1}</td>
                  <td><Link to={'/profile/' + encodeURIComponent(player.username)} className="font-semibold hover:underline">{player.username}</Link></td>
                  <td className="tabular-nums">{formatNumber(player.wins)}</td>
                  {headers.length === 4 && <td className="tabular-nums">{formatNumber(player.games)}</td>}
                </tr>
              ))}
            </BoardTable>
          ) : <BoardMessage>No scores yet.</BoardMessage>}
        </section>
      ))}
    </div>
  );
}

export default function Leaderboard({ defaultTab = 'players' }) {
  const { token } = useAuth();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState('balance');
  const tab = tabs.find(([key]) => key === params.get('tab'))?.[0] ?? defaultTab;
  const scope = scopes.find(([key]) => key === params.get('scope'))?.[0] ?? 'humans';

  function changeParam(key, value, defaultValue) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value === defaultValue) next.delete(key);
      else next.set(key, value);
      return next;
    }, { preventScrollReset: true });
  }

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(circle_at_12%_0%,#123043_0%,transparent_38%)]">
      <div className="mx-auto max-w-6xl space-y-5">
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
          {tab === 'reactions' ? 'Group Reactions' : 'Leaderboards'}
        </h1>
        <Pills label="Leaderboard boards" options={tabs} value={tab} onChange={value => changeParam('tab', value, defaultTab)} />
        {tab === 'players' && <PlayerBoard scope={scope} setScope={value => changeParam('scope', value, 'humans')} sort={sort} setSort={setSort} />}
        {tab === 'reactions' && <ReactionBoard isGuest={!token} />}
        {tab === 'arcade' && <ArcadeBoards />}
      </div>
    </PageFrame>
  );
}
