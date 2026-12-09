import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Ban, Coins, RefreshCcw, Search, ShieldCheck, UserRound } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { CoinStepper, ConfirmDialog, SearchableSelect } from './AdminControls';

const filters = ['All', 'Humans', 'Bots', 'Staff', 'Banned'];
const staffRoles = ['game-master', 'admin', 'global-admin'];

function Avatar({ user }) {
  return user.profileImage ? (
    <img
      src={
        user.profileImage.startsWith('/uploads/')
          ? `${API_BASE}${user.profileImage}`
          : user.profileImage
      }
      alt=""
      className="h-11 w-11 shrink-0 rounded-2xl border border-white/10 object-cover"
    />
  ) : (
    <span
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/15 bg-cyan-200/[0.07] text-sm font-bold uppercase text-cyan-100"
      aria-hidden="true"
    >
      {user.username?.slice(0, 2)}
    </span>
  );
}

export default function AdminUsers({ user: currentUser, onBadgeChange }) {
  const { token, user: authUser } = useAuth();
  const actor = currentUser || authUser;
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [selectedUsername, setSelectedUsername] = useState('');
  const [amount, setAmount] = useState(100);
  const [balanceMode, setBalanceMode] = useState('add');
  const [confirmation, setConfirmation] = useState(null);
  const [unbanUsername, setUnbanUsername] = useState('');
  const [botRosterLimited, setBotRosterLimited] = useState(false);

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const [{ data }, botsResult] = await Promise.all([
          axios.get(`${API_BASE}/api/admin/users`, { headers, signal }),
          axios.get(`${API_BASE}/api/user/top?scope=bots`, { headers, signal }).catch(() => null),
        ]);
        if (signal?.aborted) return;
        const bots = new Map((botsResult?.data || []).map((bot) => [bot.username, bot]));
        setBotRosterLimited((botsResult?.data || []).length >= 50);
        setUsers((previous) => {
          const loadedNames = new Set(data.map((row) => row.username));
          const retainedBanned = previous.filter(
            (row) => row.status === 'banned' && !loadedNames.has(row.username)
          );
          return [...data.map((row) => ({ ...bots.get(row.username), ...row })), ...retainedBanned];
        });
        onBadgeChange?.(data.length);
      } catch (err) {
        if (!signal?.aborted) setError(err.response?.data?.message || 'Could not load users.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [headers, onBadgeChange]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const selected = users.find((row) => row.username === selectedUsername);
  const shownUsers = users.filter((row) => {
    const match = row.username.toLowerCase().includes(query.trim().toLowerCase());
    if (!match) return false;
    if (filter === 'Humans') return !row.isBot;
    if (filter === 'Bots') return Boolean(row.isBot);
    if (filter === 'Staff') return staffRoles.includes(row.role);
    if (filter === 'Banned') return row.status === 'banned';
    return true;
  });
  const isGlobalAdmin = actor?.role === 'global-admin';
  const roleLocked = !isGlobalAdmin && ['admin', 'global-admin'].includes(selected?.role);
  const selectedRole = selected?.role || 'user';
  const roles = (
    isGlobalAdmin ? ['user', 'game-master', 'admin', 'global-admin'] : ['user', 'game-master']
  ).map((value) => ({
    value,
    label: value.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase()),
  }));
  if (selected && !roles.some((option) => option.value === selectedRole))
    roles.push({ value: selectedRole, label: selectedRole.replaceAll('-', ' ') });

  const updateRole = async (role) => {
    if (!selected || busy || !role || role === selected.role) return;
    setBusy(true);
    try {
      await axios.patch(
        `${API_BASE}/api/admin/role/${encodeURIComponent(selected.username)}`,
        { role },
        { headers }
      );
      setUsers((previous) =>
        previous.map((row) => (row.username === selected.username ? { ...row, role } : row))
      );
      toast.success('Role updated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update role.');
    } finally {
      setBusy(false);
    }
  };

  const updateBalance = async (event) => {
    event.preventDefault();
    const value = Number(amount);
    if (!selected || busy || !Number.isFinite(value) || value <= 0) return;
    setBusy(true);
    try {
      const { data } = await axios.patch(
        `${API_BASE}/api/admin/balance/${encodeURIComponent(selected.username)}`,
        { amount: balanceMode === 'deduct' ? -value : value },
        { headers }
      );
      setUsers((previous) =>
        previous.map((row) =>
          row.username === selected.username ? { ...row, balance: data.newBalance } : row
        )
      );
      toast.success('Coin balance updated');
      setAmount(100);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update balance.');
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async () => {
    if (!confirmation || busy) return;
    setBusy(true);
    try {
      const { username, status } = confirmation;
      await axios.patch(
        `${API_BASE}/api/admin/status/user/${encodeURIComponent(username)}`,
        { status },
        { headers }
      );
      setUsers((previous) =>
        previous.map((row) => (row.username === username ? { ...row, status } : row))
      );
      setConfirmation(null);
      setUnbanUsername('');
      toast.success(status === 'banned' ? 'User banned' : 'User unbanned');
      await load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update user status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
          <Search size={18} className="shrink-0 text-white/40" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search users"
            aria-label="Search users"
            className="min-w-0 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/35"
          />
        </label>
        <button
          type="button"
          onClick={() => load()}
          disabled={loading || busy}
          aria-label="Reload users"
          title="Reload users"
          className="rounded-2xl border border-white/10 bg-white/5 p-3.5 text-white/70 transition hover:bg-white/10 disabled:opacity-40"
        >
          <RefreshCcw size={18} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter users">
        {filters.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${filter === value ? 'border-cyan-200/30 bg-cyan-200/10 text-cyan-100' : 'border-white/10 text-white/50 hover:bg-white/5'}`}
          >
            {value}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-200">
          {error}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm text-white/50">
          Loading users…
        </p>
      )}
      {botRosterLimited && ['Bots', 'Humans'].includes(filter) && (
        <p className="text-xs text-white/45">
          Bot identification is available for the top 50 bot accounts.
        </p>
      )}
      {filter === 'Banned' && (
        <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
          <p className="text-sm text-white/55">
            The user directory omits previously banned accounts. Accounts banned in this session
            appear below. Restore another account by username.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (unbanUsername.trim())
                setConfirmation({ username: unbanUsername.trim(), status: 'active' });
            }}
            className="mt-3 flex flex-wrap gap-2"
          >
            <input
              value={unbanUsername}
              onChange={(event) => setUnbanUsername(event.target.value)}
              aria-label="Username to unban"
              placeholder="Exact username"
              required
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm outline-none focus:border-cyan-200/40"
            />
            <button
              type="submit"
              disabled={busy || !unbanUsername.trim()}
              className="rounded-xl border border-emerald-200/20 bg-emerald-200/10 px-4 py-2 text-sm text-emerald-100 disabled:opacity-40"
            >
              Unban user
            </button>
          </form>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
        <section className="min-w-0 rounded-3xl border border-white/10 bg-white/[0.035] p-3">
          <div className="flex items-center justify-between px-2 py-2">
            <h2 className="text-sm font-semibold text-white/75">User directory</h2>
            <span className="text-xs text-white/40">{shownUsers.length} users</span>
          </div>
          <div className="max-h-[680px] space-y-2 overflow-y-auto p-1">
            {shownUsers.map((row) => (
              <button
                type="button"
                key={row.username}
                aria-pressed={selectedUsername === row.username}
                onClick={() => {
                  setSelectedUsername(row.username);
                  setAmount(100);
                  setBalanceMode('add');
                }}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${selectedUsername === row.username ? 'border-cyan-200/30 bg-cyan-200/[0.07]' : 'border-transparent bg-black/10 hover:border-white/10 hover:bg-white/[0.04]'}`}
              >
                <Avatar user={row} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{row.username}</span>
                  <span className="mt-1 block text-xs capitalize text-white/40">
                    {row.status === 'banned'
                      ? 'Banned'
                      : row.isBot
                        ? 'Bot'
                        : (row.role || 'user').replaceAll('-', ' ')}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs font-medium text-amber-100">
                  {Number(row.balance || 0).toLocaleString()}
                  <span className="mt-1 block text-[10px] font-normal text-white/40">coins</span>
                </span>
              </button>
            ))}
            {!shownUsers.length && !loading && (
              <p className="px-3 py-12 text-center text-sm text-white/40">
                No users match this view.
              </p>
            )}
          </div>
        </section>

        <aside className="min-w-0 rounded-3xl border border-white/10 bg-white/[0.035] p-5 xl:sticky xl:top-6">
          {selected ? (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <Avatar user={selected} />
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold">{selected.username}</h2>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-amber-100">
                    <Coins size={15} aria-hidden="true" />
                    {Number(selected.balance || 0).toLocaleString()} coins
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                <SearchableSelect
                  label="Account role"
                  value={selected.role || 'user'}
                  options={roles}
                  onChange={updateRole}
                  disabled={busy || roleLocked}
                  clearable={false}
                />
                {!isGlobalAdmin && (
                  <p className="text-xs leading-relaxed text-white/40">
                    Admins can assign User and Game master. Global admins manage admin-level roles.
                  </p>
                )}
              </div>
              <form onSubmit={updateBalance} className="space-y-3 border-t border-white/10 pt-5">
                <h3 className="text-sm font-semibold">Adjust coin balance</h3>
                <div className="flex gap-2" role="group" aria-label="Balance adjustment mode">
                  {['add', 'deduct'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={busy}
                      aria-pressed={balanceMode === mode}
                      onClick={() => setBalanceMode(mode)}
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold capitalize ${balanceMode === mode ? 'border-cyan-200/25 bg-cyan-200/10 text-cyan-100' : 'border-white/10 text-white/45'}`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <CoinStepper
                  label="Amount"
                  value={amount}
                  onChange={setAmount}
                  min={0}
                  presets={[100, 500, 1000, 5000]}
                  disabled={busy}
                />
                <button
                  type="submit"
                  disabled={busy || !Number.isFinite(Number(amount)) || Number(amount) <= 0}
                  className="w-full rounded-xl border border-cyan-200/20 bg-cyan-200/10 px-4 py-2.5 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-200/20 disabled:opacity-40"
                >
                  {balanceMode === 'deduct' ? 'Deduct' : 'Add'}{' '}
                  {Number(amount || 0).toLocaleString()} coins
                </button>
              </form>
              <div className="border-t border-white/10 pt-5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setConfirmation({
                      username: selected.username,
                      status: selected.status === 'banned' ? 'active' : 'banned',
                    })
                  }
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition disabled:opacity-40 ${selected.status === 'banned' ? 'border-emerald-300/20 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/20' : 'border-rose-300/20 bg-rose-300/10 text-rose-100 hover:bg-rose-300/20'}`}
                >
                  {selected.status === 'banned' ? (
                    <ShieldCheck size={16} aria-hidden="true" />
                  ) : (
                    <Ban size={16} aria-hidden="true" />
                  )}
                  {selected.status === 'banned' ? 'Unban user' : 'Ban user'}
                </button>
              </div>
            </div>
          ) : (
            <div className="py-16 text-center">
              <UserRound size={32} className="mx-auto text-white/20" aria-hidden="true" />
              <h2 className="mt-4 font-semibold text-white/70">Select an account</h2>
              <p className="mt-2 text-sm text-white/40">Manage roles, coin balances, and access.</p>
            </div>
          )}
        </aside>
      </div>
      <ConfirmDialog
        open={Boolean(confirmation)}
        title={`${confirmation?.status === 'banned' ? 'Ban' : 'Unban'} ${confirmation?.username || 'user'}?`}
        description={
          confirmation?.status === 'banned'
            ? 'This account will lose access to RPS. Confirm the account name before continuing.'
            : 'This account will become active and regain access to RPS.'
        }
        confirmLabel={confirmation?.status === 'banned' ? 'Ban user' : 'Unban user'}
        busy={busy}
        onClose={() => {
          if (!busy) setConfirmation(null);
        }}
        onConfirm={updateStatus}
      />
    </div>
  );
}
