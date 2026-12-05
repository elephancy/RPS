import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../api';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import QuickBetBar from '../../components/QuickBetBar';
import RollingBalance from '../../components/RollingBalance';
import { RpsMoveIcon } from '../../components/SvgSymbols';
import toast from 'react-hot-toast';
import { EmptyState, PageFrame, PageHero, StatCard } from '../../components/ui/page';
import soundEngine from '../../utils/soundEngine';

const CHOICES = [
  { key: 'rock', label: 'Rock' },
  { key: 'paper', label: 'Paper' },
  { key: 'scissors', label: 'Scissors' }
];

export default function RPS() {
  const { token, user, syncBalance, refreshUser } = useAuth();
  const [opponentName, setOpponentName] = useState('');
  const [opponentType, setOpponentType] = useState('user');
  const [buyIn, setBuyIn] = useState('10');
  const [lastBet, setLastBet] = useState(null);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const duelRefresh = useRef(null);
  const [choice, setChoice] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState({ wins: 0, games: 0 });
  const [invites, setInvites] = useState([]);
  const [history, setHistory] = useState([]);
  const [bots, setBots] = useState([]);
  const [loadingBots, setLoadingBots] = useState(true);
  const [userMatches, setUserMatches] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedInvite, setSelectedInvite] = useState(null);
  const userId = user?.userId ?? user?.id ?? user?._id;

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoadingBots(true);
    fetch(`${API_BASE}/api/games/rps/bots`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
    })
      .then(r => r.ok ? r.json() : [])
      .then(data => { if (!controller.signal.aborted) setBots(Array.isArray(data) ? data : []); })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoadingBots(false); });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    const query = opponentName.trim();
    if (!token || !searchOpen || query.length < 2) {
      setUserMatches([]);
      setSearchingUsers(false);
      return;
    }

    const controller = new AbortController();
    setUserMatches([]);
    setSearchingUsers(true);
    const timer = setTimeout(() => {
      fetch(`${API_BASE}/api/user/search?q=${encodeURIComponent(query)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
        .then(res => res.ok ? res.json() : [])
        .then(data => {
          if (!controller.signal.aborted) setUserMatches(Array.isArray(data) ? data : []);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setSearchingUsers(false);
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [opponentName, searchOpen, token]);

  useEffect(() => {
    if (!token) return;
    let lastMatch;
    async function poll() {
      if (playingRef.current || duelRefresh.current) return;
      const request = new AbortController();
      duelRefresh.current = request;
      async function load(path, apply) {
        const res = await fetch(`${API_BASE}/api/games/rps${path}`, {
          headers: { Authorization: `Bearer ${token}` }, signal: request.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!request.signal.aborted) apply(data);
      }
      await Promise.allSettled([
        load('/invites', data => { if (Array.isArray(data)) setInvites(data); }),
        load('/history', data => {
          if (!Array.isArray(data)) return;
          const latest = data[0]?.playedAt ?? null;
          if (lastMatch !== undefined && latest && latest !== lastMatch) void refreshUser({ silent: true });
          lastMatch = latest;
          setHistory(data);
        }),
        load('', data => setStats(data)),
      ]);
      if (duelRefresh.current === request) duelRefresh.current = null;
    }
    void poll();
    const timer = setInterval(poll, 4000);
    return () => {
      clearInterval(timer);
      duelRefresh.current?.abort();
      duelRefresh.current = null;
    };
  }, [token, refreshUser]);

  useEffect(() => {
    if (!result?.userPick || !result.winner) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => {
      if (result.winner === userId) soundEngine.win();
      else soundEngine.loss();
    }, reducedMotion ? 120 : 360);
    return () => clearTimeout(timer);
  }, [result, userId]);

  const playAgainst = async (opponent) => {
    const res = await fetch(`${API_BASE}/api/games/rps`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        ...(selectedInvite ? { inviteId: selectedInvite } : {
          opponentUsername: opponent,
          opponentType,
          buyIn: Number(buyIn),
        }),
        userChoice: choice
      })
    });

    const data = await res.json();

    if (!res.ok) {
      throw Object.assign(new Error(data.message || 'Match failed'), { status: res.status });
    }

    return data;
  };

  const handlePlay = async () => {
    if (playingRef.current) return;
    if (!opponentName.trim() || !choice) {
      setStatusMessage('Pick an opponent and a move.');
      return;
    }

    playingRef.current = true;
    duelRefresh.current?.abort();
    setPlaying(true);
    setSearchOpen(false);
    setStatusMessage('');
    setResult(null);

    try {
      const data = await playAgainst(opponentName.trim());
      setLastBet(data.buyIn ?? Number(buyIn));
      if (!data.userPick || !data.oppPick) {
        setStatusMessage(data.message || 'Challenge sent.');
        return;
      }

      if (data.balance != null) syncBalance(data.balance, data.winStreak == null ? null : { winStreak: data.winStreak });
      else void refreshUser();
      soundEngine.slam();
      setResult(data);
      setStats(prev => ({
        wins: data.winner === userId ? prev.wins + 1 : prev.wins,
        games: prev.games + 1
      }));
      if (selectedInvite) {
        setInvites(current => current.filter(invite => invite.inviteId !== selectedInvite));
        setSelectedInvite(null);
      }
    } catch (err) {
      if (selectedInvite && err.status === 409) {
        setInvites(current => current.filter(invite => invite.inviteId !== selectedInvite));
        setSelectedInvite(null);
        setOpponentName('');
      }
      setStatusMessage(err.message);
      toast.error(err.message);
    } finally {
      playingRef.current = false;
      setPlaying(false);
    }
  };

  const handleAccept = (invite) => {
    if (playingRef.current) return;
    setOpponentName(invite.fromUsername);
    setOpponentType('user');
    setBuyIn(String(invite.buyIn));
    setSelectedInvite(invite.inviteId);
    setSearchOpen(false);
    setStatusMessage(`Pick a move to accept ${invite.fromUsername}'s challenge.`);
  };

  return (
    <PageFrame className="bg-[radial-gradient(circle_at_18%_5%,rgba(236,72,153,0.14),transparent_32%),radial-gradient(circle_at_88%_2%,rgba(59,130,246,0.12),transparent_32%),linear-gradient(180deg,#08111f_0%,#09090b_55%,#020202_100%)]">
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHero
          title="RPS Arena"
          description="Challenge real players or bots. Pick a move, set the buy-in, and resolve a fast wager."
          actions={(
            <>
              <StatCard label="Wins" value={stats.wins} tone="text-emerald-100" />
              <StatCard label="Games" value={stats.games} tone="text-cyan-100" />
              <StatCard label="Balance" value={<RollingBalance value={user?.balance} />} tone="text-amber-100" />
            </>
          )}
        />

        <div className="grid gap-6 xl:grid-cols-[1.3fr_0.9fr]">
          <div className="min-w-0 rounded-[32px] border border-white/10 bg-white/[0.055] p-4 shadow-2xl sm:p-5">
            {invites.length > 0 && (
              <div className="mb-5 rounded-2xl border border-white/10 bg-black/25 p-4">
                <h2 className="mb-3 text-lg font-semibold text-pink-200">Incoming challenges</h2>
                <div className="space-y-2">
                  {invites.map(inv => (
                    <div key={inv.inviteId} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2">
                      <div className="min-w-0 break-words">
                        <span className="font-semibold">{inv.fromUsername}</span>
                        <p className="text-sm text-amber-100">{Number(inv.buyIn).toLocaleString()} coin buy-in</p>
                      </div>
                      <Button size="sm" disabled={playing} onClick={() => handleAccept(inv)}>Accept</Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <label htmlFor="rps-opponent" className="mb-2 block text-sm font-medium text-white/75">Opponent</label>
                <div
                  className="relative"
                  onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
                  }}
                  onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); }}
                >
                  <Input
                    id="rps-opponent"
                    placeholder="Type a username or select a bot"
                    value={opponentName}
                    disabled={playing}
                    autoComplete="off"
                    onChange={event => {
                      setOpponentName(event.target.value);
                      setOpponentType('user');
                      setSelectedInvite(null);
                      setSearchOpen(true);
                    }}
                  />
                  {searchOpen && opponentName.trim().length >= 2 && userMatches.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-60 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 shadow-2xl">
                      {userMatches.map(match => (
                        <button
                          key={match.username}
                          type="button"
                          onClick={() => {
                            setOpponentName(match.username);
                            setOpponentType('user');
                            setSearchOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm text-white/80 transition hover:bg-white/10"
                        >
                          <span className="font-semibold">{match.username}</span>
                          {match.isBot && <span className="text-xs uppercase tracking-[0.2em] text-cyan-200">bot</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  {searchOpen && opponentName.trim().length >= 2 && !searchingUsers && userMatches.length === 0 && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-2 rounded-2xl border border-white/10 bg-slate-950 px-4 py-3 text-sm text-white/50 shadow-2xl">
                      No user found
                    </div>
                  )}
                </div>
              </div>
              <div className="md:col-span-2">
                {selectedInvite ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300/20 bg-amber-400/10 p-3">
                    <span>Recorded buy-in <strong className="text-amber-100">{Number(buyIn).toLocaleString()} coins</strong></span>
                    <Button size="sm" disabled={playing} onClick={() => {
                      setSelectedInvite(null);
                      setStatusMessage('');
                    }}>Cancel</Button>
                  </div>
                ) : (
                  <QuickBetBar value={buyIn} onChange={setBuyIn} balance={user?.balance} min={1} disabled={playing} lastBet={lastBet} label="Buy-in" />
                )}
              </div>
            </div>

            <div className="mt-5">
              <div className="mb-3 text-sm font-medium text-white/75">Your move</div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {CHOICES.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={choice === item.key}
                    disabled={playing}
                    onClick={() => setChoice(item.key)}
                    className={`rounded-2xl border px-1 py-3 text-center transition sm:px-3 ${
                      choice === item.key
                        ? 'border-pink-400 bg-pink-500/25 shadow-lg shadow-pink-500/20'
                        : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10'
                    }`}
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-black/20"><RpsMoveIcon move={item.key} /></div>
                    <div className="mt-1 text-xs font-semibold text-white/75">{item.label}</div>
                  </button>
                ))}
              </div>
            </div>
            <Button
              onClick={handlePlay}
              disabled={playing || !opponentName.trim() || !choice || Number(buyIn) < 1}
              className="mt-4 w-full"
            >
              {playing ? 'Resolving…' : selectedInvite ? 'Play challenge' : 'Challenge'}
            </Button>

            {statusMessage && (
              <div role="status" className="mt-4 rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-amber-200">
                {statusMessage}
              </div>
            )}

            {result?.userPick && (
              <div
                role="status"
                aria-label="Arena reveal"
                className="mt-5 overflow-hidden rounded-3xl border border-fuchsia-300/25 bg-linear-to-br from-fuchsia-950/65 via-slate-950 to-cyan-950/60 p-4 sm:p-5"
              >
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
                  <ArenaMove label="You" move={result.userPick} />
                  <span className="text-xs font-black text-white/60">VS</span>
                  <ArenaMove label={result.opponent || 'Opponent'} move={result.oppPick} opponent />
                </div>
                <div className="mt-4 text-xl font-bold">
                  {result.winner
                    ? result.winner === userId
                      ? 'You won.'
                      : 'You lost.'
                    : 'It was a draw.'}
                </div>
                {result.payout > 0 && (
                  <div className="mt-2 text-sm text-white/70">Payout · {result.payout.toLocaleString()} coins</div>
                )}
                {result.quip && (
                  <div className="mt-3 rounded-2xl bg-white/5 px-4 py-3 text-sm text-pink-100">
                    {result.quip}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-6">
            <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold">Bot roster</h2>
                <span className="text-xs uppercase tracking-[0.25em] text-white/45">
                  {loadingBots ? 'Loading' : `${bots.length} ready`}
                </span>
              </div>
              <div className="space-y-3">
                {!loadingBots && bots.length === 0 && (
                  <EmptyState title="No bots available" description="Bot players will appear here when the roster endpoint responds." />
                )}
                {bots.map(bot => (
                  <button
                    key={bot.name}
                    type="button"
                    disabled={playing}
                    aria-pressed={opponentType === 'bot' && opponentName === bot.name}
                    onClick={() => {
                      setOpponentName(bot.name);
                      setOpponentType('bot');
                      setSelectedInvite(null);
                      setSearchOpen(false);
                      setStatusMessage(`${bot.name} · ${bot.quip}`);
                    }}
                    className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                      opponentType === 'bot' && opponentName === bot.name
                        ? 'border-cyan-400 bg-cyan-500/20'
                        : 'border-white/10 bg-black/20 hover:border-white/20 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold">{bot.name}</div>
                        <div className="text-xs uppercase tracking-[0.25em] text-white/45">{bot.title}</div>
                      </div>
                      <div className="text-xs text-white/55">{bot.mood}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <h2 className="mb-4 text-lg font-semibold">Recent matches</h2>
              {history.length > 0 ? (
                <div className="space-y-2 text-sm">
                  {history.map((match, index) => (
                    <div key={`${match.playedAt || index}-${index}`} className="flex items-center justify-between gap-2 rounded-xl bg-black/25 px-3 py-2">
                      <div className="min-w-0 break-words">
                        <span className="font-semibold">{match.opponent}</span>
                        <span className="block text-white/60">
                          {match.yourPick} vs {match.theirPick}
                        </span>
                      </div>
                      <span
                        className={`text-xs uppercase tracking-[0.25em] ${
                          match.outcome === 'win'
                            ? 'text-emerald-300'
                            : match.outcome === 'lose'
                              ? 'text-rose-300'
                              : 'text-white/50'
                        }`}
                      >
                        {match.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-white/55">No matches yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </PageFrame>
  );
}

function ArenaMove({ label, move, opponent = false }) {
  return (
    <div
      className={`animate-bam-slam rounded-2xl border px-2 py-3 text-center ${
        opponent ? 'border-cyan-300/30 bg-cyan-300/10' : 'border-pink-300/30 bg-pink-300/10'
      }`}
      style={opponent ? { animationDelay: '80ms', animationFillMode: 'both' } : undefined}
    >
      <div className="truncate text-xs font-semibold text-white/70" title={label}>{label}</div>
      <RpsMoveIcon move={move} className="mx-auto my-1 size-12 sm:size-16" />
      <div className="text-sm font-bold capitalize">{move}</div>
    </div>
  );
}
