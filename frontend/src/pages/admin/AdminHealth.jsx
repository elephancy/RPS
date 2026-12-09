import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Activity, AlertTriangle, Bot, CheckCircle2, RefreshCcw } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';

const serviceNames = {
  api: 'API runtime',
  mongo: 'MongoDB',
  uploads: 'Image uploads',
  smtp: 'Notifications',
  marketData: 'Market data',
  publicUrls: 'Public URLs',
  content: 'Content library',
  groupReactions: 'Group reactions',
};

function readable(value) {
  if (value === null) return 'Unavailable';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function AdminHealth() {
  const { token } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recalibrating, setRecalibrating] = useState(false);
  const [normalizedBots, setNormalizedBots] = useState(null);

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const { data } = await axios.get(`${API_BASE}/api/admin/health`, { headers, signal });
        if (!signal?.aborted) setHealth(data);
      } catch (err) {
        if (!signal?.aborted)
          setError(err.response?.data?.message || 'Could not load system health.');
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

  const recalibrate = async () => {
    if (recalibrating) return;
    setRecalibrating(true);
    setNormalizedBots(null);
    try {
      const { data } = await axios.post(`${API_BASE}/api/admin/bots/recalibrate`, {}, { headers });
      setNormalizedBots(data.updatedCount);
      toast.success('Economy bots recalibrated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not recalibrate economy bots.');
    } finally {
      setRecalibrating(false);
    }
  };

  const healthyCount = Object.values(health?.checks || {}).filter((check) => check.ok).length;

  return (
    <div className="space-y-5">
      <section
        className={`rounded-3xl border p-5 sm:p-6 ${health?.ok ? 'border-emerald-300/20 bg-emerald-300/[0.06]' : 'border-white/10 bg-white/[0.04]'} backdrop-blur-xl`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl border border-white/10 bg-black/20 p-3 text-cyan-200">
              <Activity size={23} aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xl font-bold sm:text-2xl">
                {loading && !health
                  ? 'Checking services'
                  : error
                    ? 'Health check unavailable'
                    : health?.ok
                      ? 'All systems healthy'
                      : 'Services need attention'}
              </h2>
              <p className="mt-1 text-sm text-white/55">
                Runtime, storage, notifications, and content readiness.
              </p>
              {health && (
                <p className="mt-3 text-xs text-white/45">
                  {healthyCount} of {Object.keys(health.checks || {}).length} checks healthy ·{' '}
                  {health.durationMs} ms · {new Date(health.checkedAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            className="rounded-xl border border-white/10 bg-white/5 p-3 text-white/75 transition hover:bg-white/10 disabled:opacity-40"
            onClick={() => load()}
            disabled={loading}
            aria-label="Reload system health"
            title="Reload system health"
          >
            <RefreshCcw size={18} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
        {loading && (
          <p role="status" className="mt-4 text-sm text-white/55">
            Checking service status…
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-200">
            {error}
          </p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(health?.checks || {}).map(([key, check]) => (
          <section
            key={key}
            className={`min-w-0 rounded-3xl border bg-black/20 p-5 ${check.ok ? 'border-emerald-300/15' : 'border-amber-300/20'}`}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-semibold">
                {serviceNames[key] || key.replace(/([A-Z])/g, ' $1')}
              </h3>
              {check.ok ? (
                <CheckCircle2
                  size={19}
                  className="shrink-0 text-emerald-200"
                  aria-label="Healthy"
                />
              ) : (
                <AlertTriangle
                  size={19}
                  className="shrink-0 text-amber-200"
                  aria-label="Needs attention"
                />
              )}
            </div>
            <p
              className={`mt-2 text-xs font-medium uppercase tracking-wider ${check.ok ? 'text-emerald-200/80' : 'text-amber-200/80'}`}
            >
              {check.status?.replaceAll('_', ' ') || (check.ok ? 'Healthy' : 'Needs attention')}
            </p>
            <dl className="mt-4 space-y-2 text-xs">
              {Object.entries(check)
                .filter(([field]) => !['ok', 'status'].includes(field))
                .map(([field, value]) => (
                  <div
                    key={field}
                    className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-white/5 pt-2"
                  >
                    <dt className="text-white/45">{field.replace(/([A-Z])/g, ' $1')}</dt>
                    <dd className="min-w-0 max-w-full break-words text-white/75">
                      {readable(value)}
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>

      <section className="rounded-3xl border border-white/10 bg-white/[0.035] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Bot size={23} className="mt-1 shrink-0 text-violet-200" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold">Bot Recalibration</h2>
              <p className="mt-1 max-w-xl text-sm text-white/55">
                Normalize inflated economy bot balances and holdings against their current activity
                profiles.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="rounded-xl border border-violet-300/20 bg-violet-300/10 px-4 py-2.5 text-sm font-semibold text-violet-100 transition hover:bg-violet-300/20 disabled:opacity-40"
            disabled={recalibrating}
            onClick={recalibrate}
          >
            {recalibrating ? 'Recalibrating…' : 'Recalibrate bots'}
          </button>
        </div>
        {normalizedBots != null && (
          <p role="status" className="mt-4 text-sm text-emerald-200">
            {Number(normalizedBots).toLocaleString()} {normalizedBots === 1 ? 'bot' : 'bots'}{' '}
            normalized.
          </p>
        )}
      </section>
    </div>
  );
}
