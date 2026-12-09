import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Check, Pencil, RefreshCcw, Search, X } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { CoinStepper, SearchableSelect } from './AdminControls';

const inputClass =
  'w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-300/50';
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40';

function ModifyRequest({ request, busy, onClose, onSave }) {
  const [draft, setDraft] = useState(request);
  const titleId = useId();
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector('input, button')?.focus();
    return () => previous?.focus();
  }, []);
  const edit = (changes) => setDraft((previous) => ({ ...previous, ...changes }));
  const fractional = String(draft.desiredOdds || '').split('/');
  const handleKeyDown = (event) => {
    if (event.key === 'Escape' && !busy) onClose();
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]'
      )
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/15 bg-slate-950 p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <h3 id={titleId} className="text-xl font-bold">
            Modify request
          </h3>
          <button
            type="button"
            className={buttonClass}
            onClick={onClose}
            disabled={busy}
            aria-label="Close modify request"
          >
            <X size={18} />
          </button>
        </div>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSave(draft);
          }}
        >
          <label className="block text-sm text-white/70">
            Title
            <input
              required
              maxLength={140}
              className={`${inputClass} mt-2`}
              value={draft.title}
              onChange={(event) => edit({ title: event.target.value })}
            />
          </label>
          <label className="block text-sm text-white/70">
            Market
            <input
              maxLength={300}
              className={`${inputClass} mt-2`}
              value={draft.market || ''}
              onChange={(event) => edit({ market: event.target.value })}
            />
          </label>
          <SearchableSelect
            label="Odds format"
            value={draft.oddsFormat || 'decimal'}
            options={[
              { value: 'decimal', label: 'Decimal' },
              { value: 'american', label: 'American' },
              { value: 'fractional', label: 'Fractional' },
            ]}
            onChange={(value) =>
              edit({ oddsFormat: value, desiredOdds: value === 'fractional' ? '1/1' : '2' })
            }
          />
          {draft.oddsFormat === 'fractional' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <CoinStepper
                label="Odds numerator"
                suffix=""
                min={1}
                value={fractional[0] || 1}
                presets={[1, 5, 10]}
                onChange={(value) => edit({ desiredOdds: `${value}/${fractional[1] || 1}` })}
              />
              <CoinStepper
                label="Odds denominator"
                suffix=""
                min={1}
                value={fractional[1] || 1}
                presets={[1, 5, 10]}
                onChange={(value) => edit({ desiredOdds: `${fractional[0] || 1}/${value}` })}
              />
            </div>
          ) : (
            <CoinStepper
              label="Desired odds"
              suffix="odds"
              step={draft.oddsFormat === 'american' ? 1 : 0.1}
              min={draft.oddsFormat === 'american' ? undefined : 1}
              presets={draft.oddsFormat === 'american' ? [-100, 100, 200] : [0.1, 0.5, 1]}
              value={draft.desiredOdds}
              onChange={(value) => edit({ desiredOdds: String(value) })}
            />
          )}
          <CoinStepper
            label="Stake"
            min={0}
            value={draft.stake}
            onChange={(value) => edit({ stake: String(value) })}
          />
          <label className="block text-sm text-white/70">
            Admin note
            <textarea
              maxLength={600}
              rows={3}
              className={`${inputClass} mt-2 resize-y`}
              value={draft.adminNotes || ''}
              onChange={(event) => edit({ adminNotes: event.target.value })}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className={buttonClass} onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className={`${buttonClass} border-cyan-300/30 text-cyan-100`}
              disabled={busy}
            >
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function AdminRequests({ onBadgeChange }) {
  const { token } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState({});
  const [editing, setEditing] = useState(null);
  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const { data } = await axios.get(`${API_BASE}/api/requests/all`, { headers, signal });
        if (!signal?.aborted) setRequests(data);
      } catch (failure) {
        if (!signal?.aborted)
          setError(failure.response?.data?.message || 'Could not load bet requests.');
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
    onBadgeChange?.(requests.filter((request) => request.status === 'pending').length);
  }, [requests, onBadgeChange]);
  const update = async (request, action) => {
    if (busy) return;
    setBusy(true);
    try {
      const path = `${API_BASE}/api/requests/${encodeURIComponent(request._id)}`;
      const { data } =
        action === 'modify'
          ? await axios.put(
              path,
              {
                title: request.title.trim(),
                market: request.market,
                oddsFormat: request.oddsFormat,
                desiredOdds: String(request.desiredOdds ?? ''),
                stake: String(request.stake ?? ''),
                adminNotes: request.adminNotes,
              },
              { headers }
            )
          : await axios.post(
              `${path}/${action}`,
              { adminNotes: notes[request._id] ?? request.adminNotes ?? '' },
              { headers }
            );
      setRequests((previous) =>
        previous.map((row) =>
          row._id === request._id ? { ...row, ...data, userId: row.userId } : row
        )
      );
      setNotes((previous) => ({
        ...previous,
        [request._id]: data.adminNotes ?? request.adminNotes ?? '',
      }));
      setEditing(null);
      toast.success(
        action === 'modify'
          ? 'Request updated'
          : action === 'accept'
            ? 'Request accepted'
            : 'Request rejected'
      );
    } catch (failure) {
      toast.error(failure.response?.data?.message || 'Could not update request.');
    } finally {
      setBusy(false);
    }
  };
  const visible = requests.filter(
    (request) =>
      (filter === 'all' || request.status === 'pending') &&
      `${request.title} ${request.market} ${request.userId?.username || ''}`
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {['pending', 'all'].map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={filter === value}
              className={`${buttonClass} rounded-full ${filter === value ? 'border-cyan-300/40 bg-cyan-300/10 text-cyan-100' : 'text-white/60'}`}
              onClick={() => setFilter(value)}
            >
              {value === 'pending' ? 'Pending' : 'All'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={buttonClass}
          onClick={() => load()}
          disabled={loading || busy}
          aria-label="Reload bet requests"
        >
          <RefreshCcw size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      <label className="relative block">
        <Search size={17} aria-hidden="true" className="absolute left-4 top-3.5 text-white/40" />
        <input
          aria-label="Search bet requests"
          className={`${inputClass} pl-11`}
          placeholder="Search requests, markets, or users"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-rose-200">
          {error}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm text-white/55">
          Loading requests…
        </p>
      )}
      <div className="space-y-3">
        {visible.map((request) => (
          <article
            key={request._id}
            className="rounded-3xl border border-white/10 bg-white/[0.035] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-white/45">
                  {request.userId?.username || 'Deleted user'}
                </p>
                <h3 className="mt-1 text-lg font-bold">{request.title}</h3>
                {request.market && <p className="mt-1 text-sm text-white/60">{request.market}</p>}
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs capitalize ${request.status === 'pending' ? 'border-amber-300/20 text-amber-100' : request.status === 'accepted' ? 'border-emerald-300/20 text-emerald-100' : 'border-rose-300/20 text-rose-100'}`}
              >
                {request.status}
              </span>
            </div>
            <div className="my-4 flex flex-wrap gap-4 text-sm">
              <span className="text-white/55">
                Odds <strong className="ml-1 text-white">{request.desiredOdds || '—'}</strong>{' '}
                <span className="text-xs">{request.oddsFormat}</span>
              </span>
              <span className="text-white/55">
                Stake <strong className="ml-1 text-white">{request.stake || '—'} coins</strong>
              </span>
            </div>
            {request.notes && <p className="mb-4 text-sm text-white/65">{request.notes}</p>}
            <label className="block text-xs text-white/55">
              Optional admin note
              <input
                maxLength={600}
                className={`${inputClass} mt-2`}
                value={notes[request._id] ?? request.adminNotes ?? ''}
                onChange={(event) =>
                  setNotes((previous) => ({ ...previous, [request._id]: event.target.value }))
                }
              />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() =>
                  setEditing({ ...request, adminNotes: notes[request._id] ?? request.adminNotes })
                }
              >
                <Pencil size={15} />
                Modify
              </button>
              {request.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className={`${buttonClass} border-emerald-300/25 text-emerald-100`}
                    disabled={busy}
                    onClick={() => update(request, 'accept')}
                  >
                    <Check size={15} />
                    Accept
                  </button>
                  <button
                    type="button"
                    className={`${buttonClass} border-rose-300/25 text-rose-100`}
                    disabled={busy}
                    onClick={() => update(request, 'reject')}
                  >
                    <X size={15} />
                    Reject
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!loading && !error && !visible.length && (
        <p className="rounded-3xl border border-dashed border-white/10 p-8 text-center text-sm text-white/45">
          No requests match this view.
        </p>
      )}
      {editing && (
        <ModifyRequest
          key={editing._id}
          request={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(request) => update(request, 'modify')}
        />
      )}
    </section>
  );
}
