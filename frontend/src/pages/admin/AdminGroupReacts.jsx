import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
  Clock3,
  FlaskConical,
  Radio,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { CoinStepper, ConfirmDialog, SearchableSelect, ToggleSwitch } from './AdminControls';
import { nextCairoMidnight } from './cairoTime.mjs';

const endpoint = `${API_BASE}/api/group-reacts/admin`;
const cardClass = 'rounded-3xl border border-white/10 bg-white/[0.04] p-5 sm:p-6';
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-200/25 bg-cyan-300/10 px-4 py-2.5 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-300/20 disabled:cursor-not-allowed disabled:opacity-40';
const inputClass =
  'w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none transition focus:border-cyan-200/50 disabled:opacity-50';
const cairoTime = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Africa/Cairo',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const tieOptions = [
  { value: 'split', label: 'Split pot evenly' },
  { value: 'full', label: 'Full prize each' },
];

const number = (value) => Number(value ?? 0).toLocaleString();

function formatCairoTime(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? `${cairoTime.format(timestamp)} Cairo`
    : 'Awaiting first ingest';
}

function MidnightCountdown() {
  const [now, setNow] = useState(Date.now);
  const [midnight, setMidnight] = useState(nextCairoMidnight);
  useEffect(() => {
    const timer = setInterval(() => {
      const timestamp = Date.now();
      setNow(timestamp);
      setMidnight(current => timestamp >= current ? nextCairoMidnight(timestamp) : current);
    }, 1_000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((midnight - now) / 1000));
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return (
    <span className="font-mono text-lg font-semibold tabular-nums text-white">
      {parts.map((part) => String(part).padStart(2, '0')).join(':')}
    </span>
  );
}

function PayoutWinners({ winners = [] }) {
  return (
    <ul className="mt-3 divide-y divide-white/5 text-sm">
      {winners.map((winner) => (
        <li
          key={winner.participantKey}
          className="flex flex-wrap items-center justify-between gap-2 py-2"
        >
          <span className="min-w-0 break-words text-white/80">
            <span className="mr-2 text-cyan-200">#{winner.rank}</span>
            {winner.displayName}
            {winner.linkedUsername ? ` (@${winner.linkedUsername})` : ''}
            <span className="ml-2 text-white/40">{number(winner.reacts)} reacts</span>
          </span>
          <span className={winner.paid ? 'text-emerald-200' : 'text-white/40'}>
            {number(winner.coinsAwarded)} coins · {winner.paid ? 'Paid' : 'Unpaid'}
          </span>
        </li>
      ))}
      {!winners.length && <li className="py-2 text-white/45">No eligible winners.</li>}
    </ul>
  );
}

export default function AdminGroupReacts({ onBadgeChange }) {
  const { token } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [configDraft, setConfigDraft] = useState(null);
  const [participantDrafts, setParticipantDrafts] = useState({});
  const [search, setSearch] = useState('');
  const [simulation, setSimulation] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const disabled = loading || busy;

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setLoadError('');
      try {
        const { data } = await axios.get(`${endpoint}/state`, { headers, signal });
        if (!signal?.aborted) setState(data);
      } catch (error) {
        if (!signal?.aborted)
          setLoadError(error.response?.data?.message || 'Could not load group reactions.');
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

  const participants = state?.participants ?? [];
  const visibleCount = participants.filter((participant) => participant.visible !== false).length;
  useEffect(() => {
    if (state) onBadgeChange?.(visibleCount);
  }, [onBadgeChange, state, visibleCount]);

  const filteredParticipants = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (state?.participants ?? []).filter((participant) =>
      [
        participant.displayName,
        participant.pushNameHint,
        participant.participantKey,
        participant.linkedMemberSlug,
        state?.users?.find((user) => user._id === participant.linkedUserId)?.username,
      ].some((value) =>
        String(value ?? '')
          .toLowerCase()
          .includes(query)
      )
    );
  }, [search, state]);
  const userOptions = useMemo(
    () => (state?.users ?? []).map((user) => ({ value: user._id, label: user.username })),
    [state?.users]
  );
  const memberOptions = useMemo(
    () => (state?.memberSlugs ?? []).map((slug) => ({ value: slug, label: slug })),
    [state?.memberSlugs]
  );
  const settings = configDraft || state?.config;

  async function mutate(method, path, body, onSuccess) {
    if (disabled) return false;
    setBusy(true);
    try {
      const { data } = await axios.request({
        method,
        url: `${endpoint}${path}`,
        data: body,
        headers,
      });
      await onSuccess(data);
      return true;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Group reactions update failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const editConfig = (changes) =>
    setConfigDraft((previous) => ({ ...(previous || state.config), ...changes }));
  const editParticipant = (key, changes) =>
    setParticipantDrafts((previous) => ({ ...previous, [key]: { ...previous[key], ...changes } }));

  function saveConfig(event) {
    event.preventDefault();
    const { dailyPrizes, tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled } = settings;
    mutate(
      'put',
      '/config',
      {
        dailyPrizes: dailyPrizes.map(Number),
        tiePolicy,
        stockMomentumEnabled,
        autoDailyBetsEnabled,
      },
      ({ config }) => {
        setState((previous) => ({ ...previous, config }));
        setConfigDraft(null);
        toast.success('Daily payout settings saved');
      }
    );
  }

  function saveParticipant(key) {
    const draft = participantDrafts[key];
    if (!draft) return;
    mutate('patch', `/participants/${encodeURIComponent(key)}`, draft, ({ participant }) => {
      setState((previous) => ({
        ...previous,
        participants: previous.participants.map((row) =>
          row.participantKey === key ? participant : row
        ),
      }));
      setParticipantDrafts((previous) => {
        const remaining = { ...previous };
        delete remaining[key];
        return remaining;
      });
      toast.success('Participant mapping saved');
    });
  }

  async function simulate(mode) {
    setSimulation(null);
    return mutate(
      'post',
      '/simulate',
      mode === 'settle-day' ? { mode, force: true } : { mode },
      async (result) => {
        setSimulation({ ...result, mode });
        if (mode !== 'spam-toggle-check') await load();
      }
    );
  }

  async function confirmAction() {
    if (confirmation.kind === 'payout') {
      if (await simulate('settle-day')) setConfirmation(null);
      return;
    }
    const key = confirmation.participant.participantKey;
    const removed = await mutate(
      'delete',
      `/participants/${encodeURIComponent(key)}`,
      undefined,
      () => {
        setState((previous) => ({
          ...previous,
          participants: previous.participants.filter((row) => row.participantKey !== key),
        }));
        setParticipantDrafts((previous) => {
          const remaining = { ...previous };
          delete remaining[key];
          return remaining;
        });
        toast.success('Participant removed');
      }
    );
    if (removed) setConfirmation(null);
  }

  return (
    <div className="space-y-6">
      <section
        aria-label="Group reactions status"
        className="flex flex-wrap items-center gap-5 rounded-3xl border border-cyan-200/15 bg-cyan-300/[0.04] p-5"
      >
        <div className="min-w-40 flex-1">
          <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-cyan-100/60">
            <Clock3 size={14} aria-hidden="true" />
            Cairo midnight in
          </div>
          <MidnightCountdown />
        </div>
        <div className="min-w-40 flex-1">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-white/45">
            <Radio size={14} aria-hidden="true" />
            Last ingest
          </div>
          <p className="text-sm text-white/80">{formatCairoTime(state?.config?.lastIngestedAt)}</p>
        </div>
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-white/45">
            <Users size={14} aria-hidden="true" />
            Live participants
          </div>
          <p className="text-lg font-semibold tabular-nums">{state ? number(visibleCount) : '—'}</p>
        </div>
        <button
          type="button"
          onClick={() => load()}
          disabled={disabled}
          className="rounded-xl border border-white/10 bg-white/5 p-3 text-white/70 transition hover:bg-white/10 disabled:opacity-40"
          aria-label="Reload group reactions"
          title="Reload group reactions"
        >
          <RefreshCw size={18} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </section>
      {loading && !state && (
        <p role="status" className="text-sm text-white/60">
          Loading group reactions…
        </p>
      )}
      {loadError && (
        <p
          role="alert"
          className="rounded-2xl border border-rose-300/20 bg-rose-300/5 p-4 text-sm text-rose-200"
        >
          {loadError}
        </p>
      )}
      {state && (
        <>
          <form onSubmit={saveConfig} className={cardClass}>
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-white">Daily Payout &amp; Mode Settings</h2>
              <p className="mt-1 text-sm text-white/45">
                Daily prizes settle at midnight in Cairo for eligible linked accounts.
              </p>
            </div>
            <div className="grid gap-4 xl:grid-cols-3">
              {[0, 1, 2].map((index) => (
                <CoinStepper
                  key={index}
                  label={`#${index + 1} prize`}
                  min={0}
                  max={100000}
                  value={settings.dailyPrizes[index] ?? 0}
                  disabled={disabled}
                  onChange={(value) => {
                    const prizes = Array.from(
                      { length: Math.max(3, settings.dailyPrizes.length) },
                      (_, position) => settings.dailyPrizes[position] ?? 0
                    );
                    prizes[index] = value;
                    editConfig({ dailyPrizes: prizes });
                  }}
                />
              ))}
            </div>
            <div className="mt-5 grid items-start gap-5 xl:grid-cols-3">
              <SearchableSelect
                label="Tie Policy"
                options={tieOptions}
                value={settings.tiePolicy}
                disabled={disabled}
                clearable={false}
                onChange={(value) => editConfig({ tiePolicy: value })}
              />
              <ToggleSwitch
                label="Member Stock Momentum"
                description="Apply group reaction activity to linked member stocks."
                checked={settings.stockMomentumEnabled}
                disabled={disabled}
                onChange={(value) => editConfig({ stockMomentumEnabled: value })}
              />
              <ToggleSwitch
                label="Auto-Daily Group Bets"
                description="Create group markets automatically for each Cairo day."
                checked={settings.autoDailyBetsEnabled}
                disabled={disabled}
                onChange={(value) => editConfig({ autoDailyBetsEnabled: value })}
              />
            </div>
            <div className="mt-5 border-t border-white/5 pt-4">
              <button type="submit" className={buttonClass} disabled={!configDraft || disabled}>
                <Save size={15} aria-hidden="true" />
                Save settings
              </button>
            </div>
          </form>

          <section className={cardClass}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Participant Mapping</h2>
                <p className="mt-1 text-sm text-white/45">
                  {number(participants.length)} discovered members · {number(visibleCount)} visible
                </p>
              </div>
              <label className="relative block w-full sm:w-72">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search participants"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search participants…"
                  className={`${inputClass} pl-9`}
                />
              </label>
            </div>
            <div className="space-y-3">
              {filteredParticipants.map((participant) => {
                const key = participant.participantKey;
                const draft = participantDrafts[key];
                const row = { ...participant, ...draft };
                const name = participant.pushNameHint || participant.displayName || key;
                const linkedUserId = row.linkedUserId?._id || row.linkedUserId || '';
                const currentUserOptions =
                  linkedUserId && !userOptions.some((option) => option.value === linkedUserId)
                    ? [{ value: linkedUserId, label: 'Unlisted linked user' }, ...userOptions]
                    : userOptions;
                const currentMemberOptions =
                  row.linkedMemberSlug &&
                  !memberOptions.some((option) => option.value === row.linkedMemberSlug)
                    ? [
                        { value: row.linkedMemberSlug, label: row.linkedMemberSlug },
                        ...memberOptions,
                      ]
                    : memberOptions;
                return (
                  <article
                    key={key}
                    className="min-w-0 rounded-2xl border border-white/10 bg-black/15 p-4"
                  >
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="break-words font-semibold text-white/90">{name}</h3>
                        <p className="mt-1 break-all text-xs text-white/35">{key}</p>
                      </div>
                      <div className="flex gap-2 text-xs">
                        <span className="rounded-full border border-cyan-200/15 bg-cyan-300/5 px-3 py-1.5 text-cyan-100">
                          Today{' '}
                          <strong className="ml-1 tabular-nums">
                            {number(participant.todayReacts)}
                          </strong>
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-white/65">
                          All-Time{' '}
                          <strong className="ml-1 tabular-nums">
                            {number(participant.allTimeReacts)}
                          </strong>
                        </span>
                      </div>
                    </div>
                    <div className="grid gap-4 md:grid-cols-3">
                      <label className="block text-sm text-white/70">
                        <span className="mb-2 block">Display Name</span>
                        <input
                          aria-label={`Display name for ${name}`}
                          maxLength={120}
                          className={inputClass}
                          value={row.displayName || ''}
                          disabled={disabled}
                          onChange={(event) =>
                            editParticipant(key, { displayName: event.target.value })
                          }
                        />
                      </label>
                      <SearchableSelect
                        label={`Linked RPS User for ${name}`}
                        placeholder="Unlinked"
                        value={linkedUserId}
                        options={currentUserOptions}
                        disabled={disabled}
                        clearable
                        onChange={(value) => editParticipant(key, { linkedUserId: value || null })}
                      />
                      <SearchableSelect
                        label={`Linked Member Stock for ${name}`}
                        placeholder="Unlinked"
                        value={row.linkedMemberSlug || ''}
                        options={currentMemberOptions}
                        disabled={disabled}
                        clearable
                        onChange={(value) =>
                          editParticipant(key, { linkedMemberSlug: value || '' })
                        }
                      />
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-white/5 pt-4">
                      <ToggleSwitch
                        label={`Visible · ${name}`}
                        checked={row.visible !== false}
                        disabled={disabled}
                        onChange={(value) => editParticipant(key, { visible: value })}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          aria-label={`Remove participant ${name}`}
                          onClick={() => setConfirmation({ kind: 'remove', participant })}
                          disabled={disabled}
                          className="inline-flex items-center gap-2 rounded-xl border border-rose-300/15 px-3 py-2 text-sm text-rose-200/80 transition hover:bg-rose-300/10 disabled:opacity-40"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Remove
                        </button>
                        <button
                          type="button"
                          aria-label={`Save ${name}`}
                          onClick={() => saveParticipant(key)}
                          disabled={!draft || disabled}
                          className={buttonClass}
                        >
                          <Save size={15} aria-hidden="true" />
                          Save
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {!filteredParticipants.length && (
              <p className="py-7 text-center text-sm text-white/45">
                {participants.length
                  ? 'No participants match your search.'
                  : 'Participants will appear after the first group ingest.'}
              </p>
            )}
          </section>

          <section className={cardClass}>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Trophy size={18} className="text-cyan-200" aria-hidden="true" />
              Recent Daily Payouts
            </h2>
            <ul className="mt-5 space-y-3">
              {(state.recentPayouts ?? []).map((payout) => (
                <li
                  key={payout.dateKey}
                  className="rounded-2xl border border-white/10 bg-black/15 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {payout.dateKey}
                      <span className="ml-3 text-sm font-medium text-cyan-100">
                        {number(payout.totalAwarded)} coins awarded
                      </span>
                    </h3>
                    {payout.settledAt && (
                      <span className="text-xs text-white/40">
                        {formatCairoTime(payout.settledAt)}
                      </span>
                    )}
                  </div>
                  <PayoutWinners winners={payout.winners} />
                </li>
              ))}
            </ul>
            {!state.recentPayouts?.length && (
              <p className="mt-4 text-sm text-white/45">No daily payouts yet.</p>
            )}
          </section>

          <details className={cardClass}>
            <summary className="cursor-pointer text-sm font-semibold text-white/70">
              <span className="ml-2 inline-flex items-center gap-2">
                <FlaskConical size={17} aria-hidden="true" />
                Testing &amp; Simulator Tools
              </span>
            </summary>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-white/45">
              These tools change group reaction data. A forced Cairo payout settles the current day
              and credits eligible linked accounts.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {[
                ['seed-demo', 'Seed Demo Group'],
                ['burst', 'Simulate Reaction Burst'],
                ['spam-toggle-check', 'Run Anti-Spam 250x Toggle Test'],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/75 transition hover:bg-white/10 disabled:opacity-40"
                  disabled={disabled}
                  onClick={() => simulate(mode)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                onClick={() => setConfirmation({ kind: 'payout' })}
                className="rounded-xl border border-rose-300/20 bg-rose-300/5 px-3 py-2 text-sm text-rose-100 transition hover:bg-rose-300/10 disabled:opacity-40"
              >
                Trigger Cairo Midnight Payout
              </button>
            </div>
            {simulation && (
              <div
                role="status"
                className={`mt-4 rounded-2xl border p-4 text-sm ${simulation.passed === false ? 'border-rose-300/20 bg-rose-300/5 text-rose-100' : 'border-cyan-300/20 bg-cyan-300/5 text-cyan-100'}`}
              >
                {simulation.mode === 'spam-toggle-check' && (
                  <p>
                    Anti-spam test {simulation.passed ? 'passed' : 'failed'} ·{' '}
                    {number(simulation.togglesSimulated)} toggles · Net reaction count{' '}
                    {number(simulation.netDelta)}
                  </p>
                )}
                {simulation.mode === 'seed-demo' && (
                  <p>
                    {number(simulation.participantsIngested)} demo participants ingested for{' '}
                    {simulation.dateKey}.
                  </p>
                )}
                {simulation.mode === 'burst' && (
                  <p>
                    {number(simulation.reactionsSimulated)} reactions simulated across{' '}
                    {number(simulation.participantsIngested)} participants.
                  </p>
                )}
                {simulation.payout && (
                  <>
                    <p>
                      {simulation.payout.dateKey} payout · {number(simulation.payout.totalAwarded)}{' '}
                      coins awarded
                    </p>
                    <PayoutWinners
                      winners={simulation.payout.winners?.filter((winner) => winner.paid)}
                    />
                  </>
                )}
              </div>
            )}
          </details>
        </>
      )}
      <ConfirmDialog
        open={Boolean(confirmation)}
        title={
          confirmation?.kind === 'payout' ? 'Trigger Cairo Midnight Payout?' : 'Remove Participant?'
        }
        description={
          confirmation?.kind === 'payout'
            ? 'This forces settlement for the current Cairo day and awards coins to eligible linked accounts. Review the standings and prize settings before continuing.'
            : `Remove ${confirmation?.participant?.displayName || confirmation?.participant?.pushNameHint || 'this participant'} from group reactions? This action cannot be undone.`
        }
        confirmLabel={confirmation?.kind === 'payout' ? 'Trigger payout' : 'Remove participant'}
        busy={busy}
        onClose={() => setConfirmation(null)}
        onConfirm={confirmAction}
      />
    </div>
  );
}
