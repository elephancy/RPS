import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Clock3, RefreshCw, Search } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';

const filters = ['All', 'Balance', 'Status', 'Role', 'Bets', 'Content', 'Group Reacts'];

function text(value) {
  if (value == null) return '';
  return typeof value === 'object' ? value.username || JSON.stringify(value) : String(value);
}

function category(log) {
  const action = text(log.action).toLowerCase();
  const targetType = text(log.targetType).toLowerCase();
  if (
    /group.?react|cairo|participant|daily payout/.test(
      `${action} ${text(log.details).toLowerCase()}`
    )
  )
    return 'Group Reacts';
  if (action.includes('balance')) return 'Balance';
  if (action.includes('status') || /ban|unban/.test(action)) return 'Status';
  if (action.includes('role')) return 'Role';
  if (targetType === 'bet' || /bet|odds|finaliz/.test(action)) return 'Bets';
  if (/task|achievement|item|store/.test(`${targetType} ${action}`)) return 'Content';
  return 'Other';
}

export default function AdminLogs({ onBadgeChange }) {
  const { token } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const { data } = await axios.get(`${API_BASE}/api/admin/logs`, { headers, signal });
        if (!signal?.aborted) setLogs(Array.isArray(data) ? data : data.logs || []);
      } catch (err) {
        if (!signal?.aborted)
          setError(err.response?.data?.message || 'Could not load activity logs.');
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
    onBadgeChange?.(logs.length);
  }, [logs.length, onBadgeChange]);

  const visible = logs.filter((log) => {
    const matchesCategory = filter === 'All' || category(log) === filter;
    return (
      matchesCategory &&
      [log.admin, log.target, log.details, log.action]
        .map(text)
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase())
    );
  });

  return (
    <section
      className="rounded-[28px] border border-white/10 bg-white/[0.035] p-5 sm:p-6"
      aria-label="Admin activity logs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">Activity timeline</h2>
          <p className="mt-1 text-sm text-white/45">
            {visible.length.toLocaleString()} matching events
          </p>
        </div>
        <button
          type="button"
          onClick={() => load()}
          disabled={loading}
          aria-label="Reload activity logs"
          title="Reload activity logs"
          className="rounded-xl border border-white/10 bg-white/5 p-3 text-white/70 transition hover:border-cyan-300/30 hover:text-cyan-100 disabled:opacity-40"
        >
          <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      <label className="relative mt-5 block">
        <Search size={17} className="pointer-events-none absolute left-4 top-3.5 text-white/40" />
        <input
          aria-label="Search activity logs"
          placeholder="Search admin, target, or details"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full rounded-2xl border border-white/10 bg-black/25 py-3 pl-11 pr-4 text-sm outline-none placeholder:text-white/35 focus:border-cyan-300/50"
        />
      </label>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="Filter actions">
        {filters.map((value) => (
          <button
            type="button"
            key={value}
            onClick={() => setFilter(value)}
            aria-pressed={filter === value}
            className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition ${filter === value ? 'border-cyan-300/30 bg-cyan-300/10 text-cyan-100' : 'border-white/10 text-white/50 hover:bg-white/5 hover:text-white'}`}
          >
            {value}
          </button>
        ))}
      </div>
      {loading && (
        <p className="mt-5 text-sm text-white/50" role="status">
          Loading activity…
        </p>
      )}
      {error && (
        <p
          className="mt-5 rounded-2xl border border-rose-300/20 bg-rose-300/5 p-4 text-sm text-rose-100"
          role="alert"
        >
          {error}
        </p>
      )}
      <ol
        className="mt-6 max-h-[720px] space-y-3 overflow-y-auto pr-1"
        aria-label="Activity events"
      >
        {visible.map((log, index) => {
          const date = new Date(log.timestamp);
          const validDate = !Number.isNaN(date.getTime());
          return (
            <li
              key={log._id || `${log.timestamp}-${index}`}
              className="flex gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 sm:gap-4"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-300/15 bg-cyan-300/5 text-cyan-200/75">
                <Clock3 size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="break-words text-sm font-semibold text-cyan-100">
                    {text(log.action)}
                  </h3>
                  {validDate && (
                    <time
                      dateTime={date.toISOString()}
                      className="text-xs tabular-nums text-white/40"
                    >
                      {date.toLocaleString()}
                    </time>
                  )}
                </div>
                {log.details && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-white/65">
                    {text(log.details)}
                  </p>
                )}
                <p className="mt-3 break-words text-xs text-white/40">
                  <span className="text-white/65">{text(log.admin) || 'System'}</span>
                  {log.target && <> · {text(log.target)}</>} · {category(log)}
                </p>
              </div>
            </li>
          );
        })}
        {!loading && !error && !visible.length && (
          <li className="py-12 text-center text-sm text-white/45">
            {logs.length ? 'No events match your filters.' : 'No activity recorded yet.'}
          </li>
        )}
      </ol>
    </section>
  );
}
