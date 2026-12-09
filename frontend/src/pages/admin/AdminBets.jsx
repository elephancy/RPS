import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { ChevronDown, Plus, RefreshCcw, Search, Trash2, Trophy } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { CoinStepper, ConfirmDialog, DateTimePresets } from './AdminControls';

const panelClass = 'min-w-0 rounded-3xl border border-white/10 bg-white/[0.035] p-5 sm:p-6';
const inputClass =
  'w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-300/50';
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40';

export default function AdminBets({ user: suppliedUser, onBadgeChange }) {
  const { token, user: account } = useAuth();
  const user = suppliedUser || account;
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [bets, setBets] = useState([]);
  const [history, setHistory] = useState([]);
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [details, setDetails] = useState({});
  const [odds, setOdds] = useState({});
  const [winner, setWinner] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [endTime, setEndTime] = useState('');
  const nextOptionId = useRef(3);
  const detailRequest = useRef(0);
  const [options, setOptions] = useState([
    { key: 1, text: '', odds: 2 },
    { key: 2, text: '', odds: 2 },
  ]);

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const { data } = await axios.get(`${API_BASE}/api/admin/bets`, { headers, signal });
        if (!signal?.aborted) {
          setBets(data);
          setDetails((previous) =>
            Object.fromEntries(Object.entries(previous).filter(([, bet]) => bet.result))
          );
        }
      } catch (failure) {
        if (!signal?.aborted) setError(failure.response?.data?.message || 'Could not load bets.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [headers]
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    onBadgeChange?.(bets.length);
  }, [bets.length, onBadgeChange]);

  const loadHistory = useCallback(
    async (signal) => {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const { data } = await axios.get(`${API_BASE}/api/bets/history`, { headers, signal });
        if (!signal?.aborted) {
          const unique = new Map();
          for (const bet of data.history || []) {
            if (bet.result) unique.set(bet.betId, { ...bet, _id: bet.betId });
          }
          setHistory((previous) => {
            for (const bet of previous) {
              if (!unique.has(bet._id)) unique.set(bet._id, bet);
            }
            return Array.from(unique.values());
          });
          setHistoryLoaded(true);
        }
      } catch (failure) {
        if (!signal?.aborted)
          setHistoryError(failure.response?.data?.message || 'Could not load your past bets.');
      } finally {
        if (!signal?.aborted) setHistoryLoading(false);
      }
    },
    [headers]
  );
  useEffect(() => {
    if (filter !== 'past' || historyLoaded) return;
    const controller = new AbortController();
    loadHistory(controller.signal);
    return () => controller.abort();
  }, [filter, historyLoaded, loadHistory]);

  useEffect(() => {
    if (!selectedId || details[selectedId]) return;
    const request = ++detailRequest.current;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    axios
      .get(`${API_BASE}/api/bets/${encodeURIComponent(selectedId)}`, {
        headers,
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted && request === detailRequest.current) {
          setDetailLoading(false);
          setDetails((previous) => ({ ...previous, [selectedId]: data }));
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setDetailError(failure.response?.data?.message || 'Could not load bet details.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selectedId, headers, details]);

  const updateOdds = async (bet, option) => {
    if (busy) return;
    const value = Number(odds[option._id] ?? option.odds);
    if (!Number.isFinite(value) || value < 1) {
      toast.error('Odds must be at least 1.');
      return;
    }
    setBusy(true);
    try {
      await axios.patch(
        `${API_BASE}/api/admin/odds/${encodeURIComponent(bet.title)}/${encodeURIComponent(option._id)}`,
        { odds: value },
        { headers }
      );
      setDetails((previous) => ({
        ...previous,
        [bet._id]: {
          ...bet,
          options: bet.options.map((row) =>
            row._id === option._id ? { ...row, odds: value } : row
          ),
        },
      }));
      setBets((previous) =>
        previous.map((row) =>
          row._id === bet._id
            ? {
                ...row,
                options: row.options.map((entry) =>
                  entry._id === option._id ? { ...entry, odds: value } : entry
                ),
              }
            : row
        )
      );
      toast.success('Odds updated');
    } catch (failure) {
      toast.error(failure.response?.data?.message || 'Could not update odds.');
    } finally {
      setBusy(false);
    }
  };

  const finalize = async () => {
    if (!winner || busy) return;
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${API_BASE}/api/bets/finalize`,
        { betId: winner.bet._id, optionId: winner.option._id },
        { headers }
      );
      const settled = data.bet || { ...winner.bet, result: winner.option.text };
      setDetails((previous) => ({ ...previous, [settled._id]: settled }));
      setHistory((previous) => [settled, ...previous.filter((row) => row._id !== settled._id)]);
      setBets((previous) => previous.filter((row) => row._id !== settled._id));
      setWinner(null);
      setSelectedId(null);
      toast.success('Winner finalized and payouts settled');
    } catch (failure) {
      toast.error(failure.response?.data?.message || 'Could not finalize winner.');
    } finally {
      setBusy(false);
    }
  };

  const createBet = async (event) => {
    event.preventDefault();
    if (busy) return;
    const deadline = new Date(endTime);
    if (!title.trim() || !Number.isFinite(deadline.getTime()) || deadline <= new Date()) {
      toast.error('Enter a title and a future deadline.');
      return;
    }
    if (
      options.length < 2 ||
      options.some(
        (option) =>
          !option.text.trim() || !Number.isFinite(Number(option.odds)) || Number(option.odds) < 1
      )
    ) {
      toast.error('Add at least two named options with odds of 1 or higher.');
      return;
    }
    if (
      new Set(options.map((option) => option.text.trim().toLowerCase())).size !== options.length
    ) {
      toast.error('Each option needs a unique name.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(
        `${API_BASE}/api/bets/create`,
        {
          title: title.trim(),
          description: description.trim(),
          endTime: deadline.toISOString(),
          options: options.map((option) => ({
            text: option.text.trim(),
            odds: Number(option.odds),
          })),
        },
        { headers }
      );
      if (data.bet) {
        setBets((previous) => [data.bet, ...previous]);
        setDetails((previous) => ({ ...previous, [data.bet._id]: data.bet }));
      } else await load();
      setTitle('');
      setDescription('');
      setEndTime('');
      setOptions([
        { key: nextOptionId.current++, text: '', odds: 2 },
        { key: nextOptionId.current++, text: '', odds: 2 },
      ]);
      toast.success('Bet created');
    } catch (failure) {
      toast.error(failure.response?.data?.message || 'Could not create bet.');
    } finally {
      setBusy(false);
    }
  };
  const editOption = (key, changes) =>
    setOptions((previous) =>
      previous.map((option) => (option.key === key ? { ...option, ...changes } : option))
    );
  const available = filter === 'active' ? bets : history;
  const visible = available.filter((bet) =>
    `${bet.title} ${bet.description || ''}`.toLowerCase().includes(search.toLowerCase())
  );
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section className={panelClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Manage bets</h2>
          <button
            type="button"
            className={buttonClass}
            disabled={loading || historyLoading || busy}
            onClick={() => {
              load();
              if (filter === 'past') loadHistory();
            }}
            aria-label="Reload bets"
          >
            <RefreshCcw size={17} className={loading || historyLoading ? 'animate-spin' : ''} />
          </button>
        </div>
        <div className="my-4 flex gap-2">
          {['active', 'past'].map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={filter === value}
              className={`${buttonClass} rounded-full ${filter === value ? 'border-cyan-300/40 bg-cyan-300/10 text-cyan-100' : 'text-white/55'}`}
              onClick={() => {
                setFilter(value);
                setSelectedId(null);
              }}
            >
              {value === 'active' ? 'Active' : 'Past'}
            </button>
          ))}
        </div>
        <label className="relative block">
          <Search size={17} aria-hidden="true" className="absolute left-4 top-3.5 text-white/40" />
          <input
            aria-label="Search bets"
            className={`${inputClass} pl-11`}
            placeholder="Search bets"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <p className="mt-3 text-xs leading-relaxed text-white/45">
          {filter === 'active'
            ? 'Open and closed bets awaiting a winner.'
            : 'Your settled betting history and winners finalized in this session.'}
        </p>
        {(error || (filter === 'past' && historyError)) && (
          <p role="alert" className="mt-4 text-sm text-rose-200">
            {filter === 'past' ? historyError : error}
          </p>
        )}
        {(loading || historyLoading) && (
          <p role="status" className="mt-4 text-sm text-white/55">
            Loading bets…
          </p>
        )}
        <div className="mt-4 space-y-3">
          {visible.map((row) => {
            const bet = details[row._id] || row;
            const selected = selectedId === row._id;
            const canFinalize =
              user?.role !== 'game-master' ||
              (String(bet.createdBy?._id || bet.createdBy) === String(user?._id || user?.id) &&
                new Date(bet.endTime) <= new Date());
            return (
              <article
                key={row._id}
                className={`overflow-hidden rounded-2xl border ${selected ? 'border-cyan-300/25 bg-cyan-300/[0.035]' : 'border-white/10 bg-black/15'}`}
              >
                <button
                  type="button"
                  aria-expanded={selected}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left"
                  onClick={() => {
                    setSelectedId(selected ? null : row._id);
                    setDetailError('');
                  }}
                >
                  <span className="min-w-0">
                    <strong className="block break-words text-sm">{bet.title}</strong>
                    {bet.result && (
                      <span className="mt-1 block text-xs text-emerald-200">
                        Winner · {bet.result}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    size={17}
                    className={`shrink-0 text-white/45 transition ${selected ? 'rotate-180' : ''}`}
                  />
                </button>
                {selected && (
                  <div className="space-y-4 border-t border-white/10 p-4">
                    {detailLoading && !details[row._id] && (
                      <p role="status" className="text-sm text-white/55">
                        Loading details…
                      </p>
                    )}
                    {detailError && (
                      <p role="alert" className="text-sm text-rose-200">
                        {detailError}
                      </p>
                    )}
                    {bet.description && <p className="text-sm text-white/60">{bet.description}</p>}
                    {bet.endTime && (
                      <p className="text-xs text-white/45">
                        Closes {new Date(bet.endTime).toLocaleString()}
                      </p>
                    )}
                    {!bet.result && details[row._id] && !canFinalize && (
                      <p className="text-xs text-amber-100/75">
                        Game masters can finalize their own bets after the deadline.
                      </p>
                    )}
                    {(bet.options || []).map((option) => (
                      <div
                        key={option._id}
                        className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3"
                      >
                        <div className="flex justify-between gap-3 text-sm">
                          <strong>{option.text}</strong>
                          <span className="text-white/50">{option.votes?.length || 0} votes</span>
                        </div>
                        {bet.result ? (
                          <p className="text-sm text-white/60">{option.odds} odds</p>
                        ) : (
                          <>
                            <CoinStepper
                              label={`Odds for ${option.text}`}
                              suffix="odds"
                              value={odds[option._id] ?? option.odds}
                              step={0.1}
                              min={1}
                              presets={[0.1, 0.5, 1]}
                              onChange={(value) =>
                                setOdds((previous) => ({ ...previous, [option._id]: value }))
                              }
                              disabled={busy}
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className={buttonClass}
                                disabled={busy}
                                onClick={() => updateOdds(bet, option)}
                              >
                                Save odds
                              </button>
                              <button
                                type="button"
                                className={`${buttonClass} border-cyan-300/25 text-cyan-100`}
                                disabled={busy || !details[row._id] || !canFinalize}
                                onClick={() => setWinner({ bet, option })}
                              >
                                <Trophy size={15} />
                                Finalize winner
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
        {!loading && !historyLoading && !visible.length && (
          <p className="py-10 text-center text-sm text-white/45">No bets match this view.</p>
        )}
      </section>
      <form className={`${panelClass} space-y-5`} onSubmit={createBet}>
        <div>
          <h2 className="text-lg font-bold">Create bet</h2>
          <p className="mt-1 text-sm text-white/45">
            Set the deadline and the choices players can back.
          </p>
        </div>
        <label className="block text-sm text-white/70">
          Title
          <input
            required
            className={`${inputClass} mt-2`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="block text-sm text-white/70">
          Description
          <textarea
            rows={3}
            className={`${inputClass} mt-2 resize-y`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <DateTimePresets label="Betting deadline" value={endTime} onChange={setEndTime} />
        <fieldset className="space-y-3" disabled={busy}>
          <legend className="mb-3 text-sm font-semibold text-white/75">Options</legend>
          {options.map((option, index) => (
            <div
              key={option.key}
              className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3"
            >
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 text-xs text-white/55">
                  Option {index + 1}
                  <input
                    required
                    className={`${inputClass} mt-2`}
                    placeholder="Outcome name"
                    value={option.text}
                    onChange={(event) => editOption(option.key, { text: event.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className={`${buttonClass} mb-0.5 text-white/55`}
                  disabled={options.length <= 2}
                  onClick={() =>
                    setOptions((previous) => previous.filter((row) => row.key !== option.key))
                  }
                  aria-label={`Remove option ${index + 1}`}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              <CoinStepper
                label={`Starting odds for option ${index + 1}`}
                suffix="odds"
                value={option.odds}
                step={0.1}
                min={1}
                presets={[0.1, 0.5, 1]}
                onChange={(value) => editOption(option.key, { odds: value })}
              />
            </div>
          ))}
          <button
            type="button"
            className={buttonClass}
            onClick={() =>
              setOptions((previous) => [
                ...previous,
                { key: nextOptionId.current++, text: '', odds: 2 },
              ])
            }
          >
            <Plus size={16} />
            Add option
          </button>
        </fieldset>
        <button
          type="submit"
          disabled={busy || loading}
          className={`${buttonClass} w-full border-cyan-300/30 bg-cyan-300/10 py-3 text-cyan-100`}
        >
          {busy ? 'Saving…' : 'Create bet'}
        </button>
      </form>
      <ConfirmDialog
        open={Boolean(winner)}
        title="Finalize bet winner"
        description={
          winner
            ? `Declare “${winner.option.text}” the winner of “${winner.bet.title}”? This settles player payouts permanently.`
            : ''
        }
        confirmLabel="Finalize winner"
        busy={busy}
        onClose={() => setWinner(null)}
        onConfirm={finalize}
      />
    </div>
  );
}
