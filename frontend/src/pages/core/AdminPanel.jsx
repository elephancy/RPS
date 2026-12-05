import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import AdminInput from '../../components/AdminInput';
import { Button } from '../../components/ui/button';
import { RefreshCcw, ChevronDown, ChevronUp, Activity, AlertTriangle, CheckCircle2 } from 'lucide-react';
import axios from 'axios';
import { API_BASE } from '../../api';
import toast from 'react-hot-toast';

const goalOptions = [
  ['betsPlaced', 'Bets placed'],
  ['betsWon', 'Bets won'],
  ['storePurchases', 'Store purchases'],
  ['logins', 'Logins'],
  ['tasksCompleted', 'Tasks completed'],
  ['minefieldPlays', 'Minefield plays'],
  ['minefieldWins', 'Minefield wins'],
  ['puzzleSolves', 'Puzzle solves'],
  ['casinoPlays', 'Casino plays'],
  ['casinoWins', 'Casino wins'],
  ['rpsPlays', 'RPS plays'],
  ['rpsWins', 'RPS wins'],
  ['slotsPlays', 'Slots plays'],
  ['slotsWins', 'Slots wins'],
  ['marketTrades', 'Market trades'],
  ['dividendsClaimed', 'Dividends claimed'],
];

const taskTypeOptions = [['daily', 'Daily'], ['weekly', 'Weekly'], ['bonus', 'Bonus']];
const itemTypeOptions = [['badge', 'Badge'], ['power-up', 'Power-up'], ['cosmetic', 'Cosmetic']];
const effectTypeOptions = [
  ['reward-multiplier', 'Reward multiplier'],
  ['extra-safe-click', 'Extra safe click'],
  ['mine-reduction', 'Mine reduction'],
  ['slots-luck', 'Slots luck'],
  ['cosmetic', 'Cosmetic'],
];

const groupReactsUrl = `${API_BASE}/api/group-reacts/admin`;
const cairoTime = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Africa/Cairo',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const simulationActions = [
  ['seed-demo', 'Seed Demo Group'],
  ['burst', 'Simulate Reaction Burst'],
  ['spam-toggle-check', 'Run Anti-Spam 250x Toggle Test'],
  ['settle-day', 'Trigger Cairo Midnight Payout'],
];

function PayoutWinners({ winners }) {
  if (!winners.length) return <p className="text-sm text-white/65">No winners to display.</p>;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {winners.map(winner => (
        <li key={winner.participantKey} className="flex flex-wrap justify-between gap-x-3">
          <span>#{winner.rank} {winner.displayName}{winner.linkedUsername ? ` (@${winner.linkedUsername})` : ''} · {winner.reacts.toLocaleString()} reacts</span>
          <span className={winner.paid ? 'text-amber-100' : 'text-white/55'}>
            {winner.coinsAwarded.toLocaleString()} coins · {winner.paid ? 'Paid' : 'Unpaid'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function GroupReactsConsole({ headers }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [configDraft, setConfigDraft] = useState(null);
  const [participantDrafts, setParticipantDrafts] = useState({});
  const [simulation, setSimulation] = useState(null);
  const disabled = loading || busy;

  const load = useCallback(async (signal) => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await axios.get(`${groupReactsUrl}/state`, { headers, signal });
      if (!signal?.aborted) setState(data);
    } catch (err) {
      if (!signal?.aborted) setLoadError(err.response?.data?.message || 'Could not load group reactions.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [headers]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const mutate = async (method, path, body, onSuccess) => {
    if (disabled) return;
    setBusy(true);
    try {
      const { data } = await axios[method](`${groupReactsUrl}${path}`, body, { headers });
      await onSuccess(data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Group reactions update failed.');
    } finally {
      setBusy(false);
    }
  };

  const settings = configDraft || state?.config;
  const editConfig = changes => setConfigDraft(prev => ({ ...(prev || state.config), ...changes }));

  const saveConfig = event => {
    event.preventDefault();
    const { dailyPrizes, tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled } = settings;
    mutate('put', '/config', {
      dailyPrizes: dailyPrizes.map(Number), tiePolicy, stockMomentumEnabled, autoDailyBetsEnabled,
    }, ({ config }) => {
      setState(prev => ({ ...prev, config }));
      setConfigDraft(null);
      toast.success('Daily payout settings saved');
    });
  };

  const editParticipant = (key, changes) => setParticipantDrafts(prev => ({
    ...prev, [key]: { ...prev[key], ...changes },
  }));

  const saveParticipant = key => {
    const draft = participantDrafts[key];
    if (!draft) return;
    mutate('patch', `/participants/${encodeURIComponent(key)}`, draft, ({ participant }) => {
      setState(prev => ({
        ...prev,
        participants: prev.participants.map(row => row.participantKey === key ? participant : row),
      }));
      setParticipantDrafts(prev => {
        const remaining = { ...prev };
        delete remaining[key];
        return remaining;
      });
      toast.success('Participant mapping saved');
    });
  };

  const simulate = mode => {
    setSimulation(null);
    mutate('post', '/simulate', mode === 'settle-day' ? { mode, force: true } : { mode }, async result => {
      setSimulation({ mode, ...result });
      if (mode !== 'spam-toggle-check') await load();
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-black">Group Reacts</h2>
        <Button type="button" disabled={disabled} onClick={() => load()} aria-label="Reload group reactions" title="Reload group reactions">
          <RefreshCcw size={17} aria-hidden="true" />
        </Button>
      </div>
      {loading && <p role="status" className="text-sm text-white/65">Loading group reactions…</p>}
      {loadError && <p role="alert" className="text-sm text-rose-200">{loadError}</p>}

      {state && (
        <>
          <form onSubmit={saveConfig} className="glass-card p-5">
            <h3 className="text-xl font-black">Daily payout &amp; mode settings</h3>
            <p className="mt-1 text-sm text-white/65">
              Prizes settle at Cairo midnight. Last ingest {state.config.lastIngestedAt ? `${cairoTime.format(new Date(state.config.lastIngestedAt))} Cairo time` : 'has not occurred yet'}.
            </p>
            <fieldset disabled={disabled} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                {[0, 1, 2].map(index => (
                  <label key={index} className="text-sm">
                    #{index + 1} prize (coins)
                    <input
                      type="number" min="0" max="100000" step="1" required
                      className="input mt-1 px-3 py-2"
                      value={settings.dailyPrizes[index] ?? 0}
                      onChange={event => {
                        const prizes = Array.from({ length: Math.max(3, settings.dailyPrizes.length) }, (_, i) => settings.dailyPrizes[i] ?? 0);
                        prizes[index] = event.target.value;
                        editConfig({ dailyPrizes: prizes });
                      }}
                    />
                  </label>
                ))}
                <div className="text-sm">
                  <label htmlFor="group-reacts-tie-policy">Tie policy</label>
                  <select id="group-reacts-tie-policy" className="select mt-1 px-3 py-2" value={settings.tiePolicy} onChange={event => editConfig({ tiePolicy: event.target.value })}>
                    <option value="split">Split pot evenly</option>
                    <option value="full">Full prize each</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={settings.stockMomentumEnabled} onChange={event => editConfig({ stockMomentumEnabled: event.target.checked })} />Member Stock Momentum</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={settings.autoDailyBetsEnabled} onChange={event => editConfig({ autoDailyBetsEnabled: event.target.checked })} />Auto-Daily Group Bets</label>
              </div>
              <Button type="submit" disabled={!configDraft || disabled}>Save settings</Button>
            </fieldset>
          </form>

          <section className="glass-card p-5">
            <h3 className="text-xl font-black">Participant mapping</h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[790px] text-sm">
                <thead>
                  <tr>
                    <th scope="col">WhatsApp name hint</th><th scope="col">Today</th><th scope="col">All time</th>
                    <th scope="col">Display name</th><th scope="col">Linked RPS user</th><th scope="col">Linked member stock</th>
                    <th scope="col">Visible</th><th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.participants.map(participant => {
                    const key = participant.participantKey;
                    const draft = participantDrafts[key];
                    const row = { ...participant, ...draft };
                    const name = participant.pushNameHint || key;
                    return (
                      <tr key={key}>
                        <th scope="row" className="text-left font-medium">{name}</th>
                        <td>{participant.todayReacts.toLocaleString()}</td>
                        <td>{participant.allTimeReacts.toLocaleString()}</td>
                        <td><input aria-label={`Display name for ${name}`} className="input min-w-32 px-2 py-1.5" maxLength={120} value={row.displayName} disabled={disabled} onChange={event => editParticipant(key, { displayName: event.target.value })} /></td>
                        <td>
                          <select aria-label={`Linked RPS user for ${name}`} className="select min-w-32 px-2 py-1.5" value={row.linkedUserId || ''} disabled={disabled} onChange={event => editParticipant(key, { linkedUserId: event.target.value || null })}>
                            <option value="">Unlinked</option>
                            {row.linkedUserId && !state.users.some(user => user._id === row.linkedUserId) && <option value={row.linkedUserId}>Unlisted user</option>}
                            {state.users.map(user => <option key={user._id} value={user._id}>{user.username}</option>)}
                          </select>
                        </td>
                        <td>
                          <select aria-label={`Linked member stock for ${name}`} className="select min-w-32 px-2 py-1.5" value={row.linkedMemberSlug} disabled={disabled} onChange={event => editParticipant(key, { linkedMemberSlug: event.target.value })}>
                            <option value="">Unlinked</option>
                            {row.linkedMemberSlug && !state.memberSlugs.includes(row.linkedMemberSlug) && <option value={row.linkedMemberSlug}>{row.linkedMemberSlug}</option>}
                            {state.memberSlugs.map(slug => <option key={slug} value={slug}>{slug}</option>)}
                          </select>
                        </td>
                        <td><input type="checkbox" aria-label={`Visible for ${name}`} checked={row.visible} disabled={disabled} onChange={event => editParticipant(key, { visible: event.target.checked })} /></td>
                        <td><Button type="button" aria-label={`Save ${name}`} disabled={!draft || disabled} onClick={() => saveParticipant(key)}>Save</Button></td>
                      </tr>
                    );
                  })}
                  {!state.participants.length && <tr><td colSpan={8} className="py-4 text-white/65">No discovered participants.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="glass-card p-5">
            <h3 className="text-xl font-black">Fake-event simulator</h3>
            <p className="mt-1 text-sm text-white/65">A reaction burst updates visible participants. A forced payout settles the current Cairo date and credits eligible linked accounts.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {simulationActions.map(([mode, label]) => (
                <Button key={mode} type="button" disabled={disabled} onClick={() => simulate(mode)}>{label}</Button>
              ))}
            </div>
            {simulation && (
              <div role="status" className={`mt-4 rounded-2xl border p-3 text-sm ${simulation.passed === false ? 'border-rose-300/25 bg-rose-300/10 text-rose-100' : 'border-cyan-300/25 bg-cyan-300/10 text-cyan-100'}`}>
                {simulation.mode === 'spam-toggle-check' && (
                  <strong>Anti-spam test {simulation.passed ? 'passed' : 'failed'} · {simulation.togglesSimulated} toggles · Net reaction count {simulation.netDelta}</strong>
                )}
                {simulation.mode === 'seed-demo' && <strong>{simulation.participantsIngested} demo participants ingested for {simulation.dateKey}.</strong>}
                {simulation.mode === 'burst' && <strong>{simulation.reactionsSimulated} reactions simulated across {simulation.participantsIngested} participants.</strong>}
                {simulation.payout && (
                  <>
                    <strong>{simulation.payout.dateKey} payout · {simulation.payout.totalAwarded.toLocaleString()} coins awarded</strong>
                    <PayoutWinners winners={simulation.payout.winners.filter(winner => winner.paid)} />
                  </>
                )}
              </div>
            )}
          </section>

          <section className="glass-card p-5">
            <h3 className="text-xl font-black">Recent daily payouts</h3>
            <ul className="mt-4 space-y-3">
              {state.recentPayouts.map(payout => (
                <li key={payout.dateKey} className="rounded-2xl border border-white/10 bg-black/20 p-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{payout.dateKey} · {payout.totalAwarded.toLocaleString()} coins awarded</strong>
                    {payout.settledAt && <span className="text-sm text-white/65">{cairoTime.format(new Date(payout.settledAt))} Cairo time</span>}
                  </div>
                  <PayoutWinners winners={payout.winners} />
                </li>
              ))}
              {!state.recentPayouts.length && <li className="text-sm text-white/65">No daily payouts yet.</li>}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

export default function AdminPanel() {
  const { token, user } = useAuth();
  const isGlobalAdmin = user?.role === 'global-admin';
  const isAdmin = user?.role === 'admin' || isGlobalAdmin;
  const isGameMaster = user?.role === 'game-master';
  const isStaff = isAdmin || isGameMaster;
  const headers = useMemo(() => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  }), [token]);

  const [users, setUsers] = useState([]);
  const [bets, setBets] = useState([]);
  const [logs, setLogs] = useState([]);

  const [requests, setRequests] = useState([]);
  const [editReq, setEditReq] = useState(null);

  const [selUser, setSelUser] = useState(null);
  const [addFunds, setAddFunds] = useState('');
  const [selBet, setSelBet] = useState(null);

  const [optionOdds, setOptionOdds] = useState({});

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskReward, setTaskReward] = useState('');
  const [taskCategory, setTaskCategory] = useState('daily');
  const [taskGoalType, setTaskGoalType] = useState('');
  const [taskGoalAmount, setTaskGoalAmount] = useState('');

  const [achievementTitle, setAchievementTitle] = useState('');
  const [achievementCriteria, setAchievementCriteria] = useState('');
  const [achievementThreshold, setAchievementThreshold] = useState('');
  const [achievementDescription, setAchievementDescription] = useState('');
  const [achievementRewardValue, setAchievementRewardValue] = useState('');
  const [achievementIcon, setAchievementIcon] = useState('');

  const [itemName, setItemName] = useState('');
  const [itemType, setItemType] = useState('');
  const [itemEffect, setItemEffect] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemStock, setItemStock] = useState('');
  const [itemImage, setItemImage] = useState('');
  const [itemEffectType, setItemEffectType] = useState('');
  const [itemEffectValue, setItemEffectValue] = useState('');

  const [betTitle, setBetTitle] = useState('');
  const [betDescription, setBetDescription] = useState('');
  const [betEndTime, setBetEndTime] = useState('');
  const [betOptions, setBetOptions] = useState([{ text: '', odds: '' }]);

  const [showLogs, setShowLogs] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [activeTab, setActiveTab] = useState('requests');
  const [health, setHealth] = useState(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [recalibrating, setRecalibrating] = useState(false);
  const [normalizedBots, setNormalizedBots] = useState(null);
  const roleOptions = isGlobalAdmin
    ? [['user', 'User'], ['game-master', 'Game master'], ['admin', 'Admin'], ['global-admin', 'Global admin']]
    : [['user', 'User'], ['game-master', 'Game master']];

  const tabOptions = [
    ...(isAdmin ? [['health', 'Health'], ['users', 'Users']] : []),
    ['requests', 'Requests'],
    ['bets', 'Bets'],
    ...(isStaff ? [['group-reacts', 'Group Reacts']] : []),
    ['tasks', 'Tasks'],
    ['achievements', 'Achievements'],
    ['store', 'Store'],
    ...(isAdmin ? [['logs', 'Logs']] : []),
  ];

  useEffect(() => {
    if (isGameMaster && ['health', 'users', 'logs'].includes(activeTab)) {
      setActiveTab('requests');
    }
  }, [activeTab, isGameMaster]);

  useEffect(() => {
    if (itemType === 'cosmetic') {
      setItemEffectType('cosmetic');
      setItemEffectValue('1');
    }
  }, [itemType]);
  useEffect(() => {
    if (itemEffectType === 'cosmetic') {
      setItemType('cosmetic');
      setItemEffectValue('1');
    }
  }, [itemEffectType]);

  const fetchUsers = useCallback(async () => {
    const res = await axios.get(`${API_BASE}/api/admin/users`, { headers });
    const fresh = res.data;
    setUsers(fresh);
    setSelUser(prev => (
      prev && !fresh.some(u => u.username === prev.username) ? null : prev
    ));
  }, [headers]);

  const fetchBets = useCallback(async () => {
    const res = await axios.get(`${API_BASE}/api/admin/bets`, { headers });
    const fresh = res.data;
    setBets(fresh);
    setSelBet(prev => (
      prev && !fresh.some(b => b.title === prev.title) ? null : prev
    ));
  }, [headers]);

  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await axios.get(`${API_BASE}/api/admin/logs`, { headers });
      setLogs(res.data);
    } finally {
      setLoadingLogs(false);
    }
  }, [headers]);

  const fetchRequests = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/requests/all`, { headers });
      setRequests(res.data);
    } catch {
      toast.error('Failed to load requests');
    }
  }, [headers]);

  const fetchHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const res = await axios.get(`${API_BASE}/api/admin/health`, { headers });
      setHealth(res.data);
    } catch (err) {
      setHealth({
        ok: false,
        checkedAt: new Date().toISOString(),
        durationMs: 0,
        checks: {
          adminHealth: {
            ok: false,
            status: 'needs_attention',
            message: err.response?.data?.message || err.message
          }
        }
      });
    } finally {
      setLoadingHealth(false);
    }
  }, [headers]);

  const recalibrateBots = async () => {
    if (!isAdmin || recalibrating) return;
    setRecalibrating(true);
    setNormalizedBots(null);
    try {
      const { data } = await axios.post(`${API_BASE}/api/admin/bots/recalibrate`, {}, { headers });
      setNormalizedBots(data.updatedCount);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not recalibrate economy bots.');
    } finally {
      setRecalibrating(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    if (isAdmin) {
      fetchHealth();
      fetchUsers();
      fetchLogs();
    }
    fetchBets();
    fetchRequests();
  }, [token, isAdmin, fetchHealth, fetchUsers, fetchBets, fetchLogs, fetchRequests]);
  const updateRequest = async () => {
    if (!editReq) return;
    await axios.put(`${API_BASE}/api/requests/${editReq._id}`, editReq, { headers });
    toast.success('Updated');
    setEditReq(null);
    fetchRequests();
  };
  const actRequest = async (id, verb, adminNotes = '') => {
    await axios.post(`${API_BASE}/api/requests/${id}/${verb}`, { adminNotes }, { headers });
    toast.success(verb === 'accept' ? 'Accepted' : 'Rejected');
    fetchRequests();
  };

  const handleAddFunds = async () => {
    if (!selUser || !addFunds) return;
    await axios.patch(
      `${API_BASE}/api/admin/balance/${selUser.username}`,
      { amount: Number(addFunds) },
      { headers }
    );
    setAddFunds('');
    fetchUsers();
    fetchLogs();
  };

  const handleBan = async () => {
    if (!selUser) return;
    if (!window.confirm(`Ban ${selUser.username}?`)) return;
    await axios.patch(
      `${API_BASE}/api/admin/status/user/${selUser.username}`,
      { status: 'banned' },
      { headers }
    );
    fetchUsers();
    fetchLogs();
  };

  const handleRoleChange = async (role) => {
    if (!selUser) return;
    try {
      await axios.patch(
        `${API_BASE}/api/admin/role/${selUser.username}`,
        { role },
        { headers }
      );
      toast.success('Role updated', { position: 'bottom-right' });
      setSelUser(prev => prev ? { ...prev, role } : prev);
      fetchUsers();
      fetchLogs();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update role', { position: 'bottom-right' });
    }
  };

  const updateOdds = async (betTitle, optionId, newOdds) => {
    await axios.patch(
      `${API_BASE}/api/admin/odds/${encodeURIComponent(betTitle)}/${optionId}`,
      { odds: Number(newOdds) },
      { headers }
    );
    fetchBets();
    fetchLogs();
  };

  const finalizeOption = async (betId, optionId) => {
    await axios.post(
      `${API_BASE}/api/bets/finalize`,
      { betId, optionId },
      { headers }
    );
    fetchBets();
    fetchLogs();
  };

  const createTask = async () => {
    try {
      await axios.post(
        `${API_BASE}/api/tasks/create`,
        {
          title: taskTitle,
          description: taskDesc,
          reward: Number(taskReward),
          type: taskCategory,
          goalType: taskGoalType,
          goalAmount: Number(taskGoalAmount),
        },
        { headers }
      );
      toast.success('Task created');
      fetchLogs();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    }
  };

  const createAchievement = async () => {
    try {
      await axios.post(
        `${API_BASE}/api/achievements/create`,
        {
          title: achievementTitle,
          description: achievementDescription,
          criteria: achievementCriteria,
          threshold: Number(achievementThreshold),
          reward: Number(achievementRewardValue),
          icon: achievementIcon,
        },
        { headers }
      );
      toast.success('Achievement created');
      fetchLogs();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    }
  };

  const createItem = async () => {
    try {
      await axios.post(
        `${API_BASE}/api/store/create`,
        {
          name: itemName,
          type: itemType,
          effect: itemEffect,
          effectType: itemEffectType,
          effectValue: Number(itemEffectValue),
          price: Number(itemPrice),
          stock: Number(itemStock),
          image: itemImage,
        },
        { headers }
      );
      toast.success('Item created');
      fetchLogs();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    }
  };

  const handleItemImageChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('image', file);

    try {
      const res = await fetch(`${API_BASE}/api/store/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Upload failed');
      setItemImage(data.url);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAchievementIconChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('image', file);

    try {
      const res = await fetch(`${API_BASE}/api/achievements/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Upload failed');
      setAchievementIcon(data.url);
      toast.success('Achievement icon uploaded');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const createBet = async () => {
    if (!betTitle || !betEndTime || !betOptions[0].text || !betOptions[0].odds) {
      return toast.error('Fill in all required bet fields');
    }
    try {
      await axios.post(
        `${API_BASE}/api/bets/create`,
        {
          title: betTitle,
          description: betDescription,
          endTime: new Date(betEndTime),
          options: betOptions.map(o => ({ text: o.text, odds: Number(o.odds) })),
        },
        { headers }
      );
      toast.success('Bet created');
      fetchLogs();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(168,85,247,0.14),_transparent_30%),linear-gradient(180deg,#04070f_0%,#09090b_50%,#020202_100%)] pt-24 px-4 text-white sm:px-6">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="rounded-[32px] border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-2xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.35em] text-white/45">Admin</p>
              <h1 className="mt-2 text-3xl font-black sm:text-4xl">Control center</h1>
              <p className="mt-2 max-w-2xl text-white/65">
                Manage bets, requests, logs, users, and content from one place.
              </p>
            </div>
            <span className="rounded-full border border-white/10 bg-black/20 px-4 py-2 text-sm text-white/80">
              {user?.username}
            </span>
          </div>
        </header>

        <nav aria-label="Admin console" className="grid grid-cols-2 gap-2 rounded-[28px] border border-white/10 bg-white/[0.05] p-2 sm:grid-cols-3 lg:grid-cols-9">
          {tabOptions.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`rounded-2xl px-3 py-2 text-sm font-semibold transition ${activeTab === id ? 'bg-white/15 text-white shadow-lg shadow-black/10' : 'text-white/55  hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </nav>

        {activeTab === 'group-reacts' && isStaff && <GroupReactsConsole headers={headers} />}

        {activeTab === 'health' && isAdmin && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-2xl font-black">
                <Activity className="h-6 w-6 text-cyan-100" />
                Production health
              </h2>
              <p className="mt-1 text-sm text-white/55">
                Runtime checks for API, MongoDB, uploads, SMTP, market data, and public URL configuration.
              </p>
              {health?.checkedAt && (
                <p className="mt-2 text-xs uppercase tracking-[0.22em] text-white/35">
                  Last checked {new Date(health.checkedAt).toLocaleString()}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={fetchHealth}
              disabled={loadingHealth}
              aria-label="Reload system health"
              title="Reload system health"
              className="btn-secondary px-4 py-3"
            >
              <RefreshCcw className={`h-4 w-4 ${loadingHealth ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[24px] border border-white/10 bg-black/20 p-4">
            <Button type="button" disabled={recalibrating} onClick={recalibrateBots}>
              {recalibrating ? 'Recalibrating…' : 'Recalibrate Economy Bots'}
            </Button>
            {normalizedBots != null && <p role="status" className="text-sm text-emerald-100">{normalizedBots.toLocaleString()} inflated {normalizedBots === 1 ? 'bot' : 'bots'} normalized.</p>}
          </div>

          <div className="mb-5 rounded-[24px] border border-white/10 bg-black/20 p-4">
            <div className="flex items-center gap-3">
              {health?.ok ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-200" />
              ) : (
                <AlertTriangle className="h-6 w-6 text-amber-200" />
              )}
              <div>
                <div className="text-lg font-black">{health?.ok ? 'All checks healthy' : 'Some checks need attention'}</div>
                <div className="text-sm text-white/50">Duration {health?.durationMs ?? 0}ms</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {Object.entries(health?.checks || {}).map(([key, check]) => (
              <div key={key} className={`rounded-[24px] border p-4 ${check.ok ? 'border-emerald-300/20 ' : 'border-amber-300/20 '}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 wrap-anywhere">
                    <div className="text-xs uppercase tracking-[0.24em] ">{key.replace(/([A-Z])/g, ' $1')}</div>
                    <div className="mt-1 text-lg font-black capitalize">{check.status?.replace('_', ' ') || (check.ok ? 'Healthy' : 'Needs attention')}</div>
                  </div>
                  {check.ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-200" /> : <AlertTriangle className="h-5 w-5 shrink-0 text-amber-200" />}
                </div>
                <div className="mt-3 space-y-1 text-sm text-white/60">
                  {Object.entries(check)
                    .filter(([field]) => !['ok', 'status'].includes(field))
                    .map(([field, value]) => (
                      <div key={field} className="flex justify-between gap-3 border-t  pt-1">
                        <span className="min-w-0 wrap-anywhere capitalize">{field.replace(/([A-Z])/g, ' $1')}</span>
                        <span className="min-w-0 max-w-[60%] wrap-anywhere text-right">{String(value)}</span>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </section>
        )}

        {activeTab === 'requests' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xl font-semibold text-purple-300">Bet requests</h2>
            <Button type="button" onClick={fetchRequests} aria-label="Reload bet requests" title="Reload bet requests">
              <RefreshCcw size={17} aria-hidden="true" />
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr><th>User</th><th>Title</th><th>Market</th><th>Odds</th><th>Stake</th><th>Status</th><th>Admin notes</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {requests.length === 0 && <tr><td colSpan="8" className="text-center text-white/60 py-4">No requests.</td></tr>}
                {requests.map((r) => (
                  <tr key={r._id}>
                    <td>{r.userId?.username || '-'}</td>
                    <td>{r.title}</td>
                    <td>{r.market}</td>
                    <td>{r.desiredOdds}</td>
                    <td>{r.stake}</td>
                    <td className="capitalize">{r.status}</td>
                    <td>{r.adminNotes || '-'}</td>
                    <td className="space-x-2">
                      <button className="btn-secondary px-2 py-1" onClick={() => setEditReq(r)}>Modify</button>
                      <button className="btn-primary px-2 py-1" onClick={() => actRequest(r._id, 'accept')}>Accept</button>
                      <button className="btn-outline px-2 py-1" onClick={() => actRequest(r._id, 'reject')}>Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editReq && (
            <div className="mt-4 bg-white/5 p-4 rounded-xl space-y-2">
              <h3 className="font-semibold">Modify request</h3>
              {['title','market','desiredOdds','stake','adminNotes'].map((k) => (
                <div key={k}>
                  <label className="block text-sm mb-1 capitalize">{k}</label>
                  <input className="w-full px-3 py-2 rounded-sm bg-white/10 text-white"
                    value={editReq[k] || ''} onChange={(e) => setEditReq({ ...editReq, [k]: e.target.value })} />
                </div>
              ))}
              <div className="flex gap-2">
                <button className="btn-secondary" onClick={() => setEditReq(null)}>Cancel</button>
                <button className="btn-primary" onClick={updateRequest}>Save</button>
              </div>
            </div>
          )}
        </section>
        )}
        {activeTab === 'users' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <h2 className="mb-2 text-xl font-semibold">User management</h2>
          <div className="mb-4 grid max-h-56 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {users.map(u => (
              <div
                key={u.username}
                onClick={() => { setSelUser(u); setAddFunds(''); }}
                className={`cursor-pointer rounded-[22px] border p-4 transition ${selUser?.username === u.username ? 'border-cyan-200/35  shadow-lg shadow-cyan-950/20' : 'border-white/10 bg-white/[0.045] hover:bg-white/[0.075]'}`}
              >
                <div className="font-medium">{u.username}</div>
                <div className="text-sm ">${u.balance.toLocaleString()}</div>
                <div className="text-xs uppercase tracking-[0.2em] text-white/40">{u.role || 'user'}</div>
                {u.status === 'banned' && (<div className="text-xs text-red-400">BANNED</div>)}
              </div>
            ))}
          </div>
          {selUser && (
            <div className="bg-white/5 p-4 rounded-xl space-y-4">
              <div className="font-semibold">Selected: {selUser.username}</div>
              {isAdmin && (
                <AdminSelect
                  label="Role"
                  value={selUser.role || 'user'}
                  onChange={handleRoleChange}
                  options={roleOptions}
                  placeholder="Choose role"
                />
              )}
              {isAdmin && !isGlobalAdmin && (
                <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white/60">
                  Admins can assign User or Game master. Global admins can assign admin-level roles.
                </div>
              )}
              {!isAdmin && (
                <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white/60">
                  Role changes are restricted to global admins.
                </div>
              )}
              <div className="flex gap-2 items-center">
                <AdminInput label="Add Funds" type="number" value={addFunds} onChange={e => setAddFunds(e.target.value)} />
                <button onClick={handleAddFunds} className="bg-green-600 hover:bg-green-700 px-4 py-1 rounded-sm">+${addFunds || '0'}</button>
              </div>
              <button onClick={handleBan} className="rounded-2xl border border-rose-300/20 bg-rose-400/10 px-4 py-2 text-sm font-semibold text-rose-100 transition hover:bg-rose-400/20">Ban user</button>
            </div>
          )}
        </section>
        )}
        {activeTab === 'bets' && (
        <>
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl">
          <h2 className="mb-2 text-xl font-semibold">Bet management</h2>
          <div className="space-y-2 max-h-48 overflow-y-auto mb-4">
            {bets.map(bet => (
              <div key={bet.title}>
                <button
                  onClick={() => setSelBet(selBet?.title === bet.title ? null : bet)}
                  className="w-full text-left p-2 bg-white/5 hover:bg-white/10 rounded-sm flex justify-between items-center"
                >
                  <span>{bet.title}</span>
                  {selBet?.title === bet.title ? <ChevronUp /> : <ChevronDown />}
                </button>

                {selBet?.title === bet.title && (
                  <div className="pl-4 mt-2 space-y-2">
                    {bet.options.map(opt => (
                      <div key={opt._id} className="flex justify-between items-center gap-4">
                        <div>
                          <span className="font-medium">{opt.text}</span>
                          <span className="ml-2 text-white/55">({opt.odds})</span>
                        </div>
                        <div className="flex gap-2 items-center">
                          <AdminInput
                            label="Odds"
                            type="number"
                            value={optionOdds[opt._id] ?? opt.odds}
                            onChange={e => setOptionOdds(prev => ({ ...prev, [opt._id]: e.target.value }))}
                            className="w-20"
                          />
                          <button
                            onClick={() => updateOdds(bet.title, opt._id, optionOdds[opt._id] ?? opt.odds)}
                            className="bg-yellow-500 hover:bg-yellow-600 px-3 py-1 rounded-sm"
                          >
                            Update
                          </button>
                          <button
                            onClick={() => finalizeOption(bet._id, opt._id)}
                            className="bg-purple-600 hover:bg-purple-700 px-3 py-1 rounded-sm"
                          >
                            Finalize
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl space-y-4">
          <h2 className="text-xl font-semibold text-violet-300">Create bet</h2>
          <AdminInput label="Title" value={betTitle} onChange={e => setBetTitle(e.target.value)} />
          <AdminInput label="Description" value={betDescription} onChange={e => setBetDescription(e.target.value)} />
          <AdminInput label="End Time" type="datetime-local" value={betEndTime} onChange={e => setBetEndTime(e.target.value)} />
          <div className="space-y-2">
            <label className="text-sm font-medium text-white">Options</label>
            {betOptions.map((o, i) => (
              <div key={i} className="grid grid-cols-2 gap-2">
                <input className="px-3 py-2 rounded-sm bg-white/10 text-white" placeholder="Text" value={o.text}
                  onChange={e => { const a = [...betOptions]; a[i].text = e.target.value; setBetOptions(a); }} />
                <input className="px-3 py-2 rounded-sm bg-white/10 text-white" placeholder="Odds" type="number" value={o.odds}
                  onChange={e => { const a = [...betOptions]; a[i].odds = e.target.value; setBetOptions(a); }} />
              </div>
            ))}
            <button onClick={() => setBetOptions([...betOptions, { text: '', odds: '' }])} className="mt-2 px-3 py-1 bg-purple-600 hover:bg-purple-700 rounded-md text-sm font-semibold">
              + Add Option
            </button>
          </div>
          <button onClick={createBet} className="bg-purple-600 hover:bg-purple-700 w-full py-2 rounded-md font-bold mt-4">Create Bet</button>
        </section>
        </>
        )}
        {activeTab === 'tasks' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl space-y-4">
          <h2 className="text-xl font-semibold text-sky-300">Create task</h2>
          <AdminInput label="Title" value={taskTitle} onChange={e => setTaskTitle(e.target.value)} />
          <AdminInput label="Description" value={taskDesc} onChange={e => setTaskDesc(e.target.value)} />
          <AdminInput label="Reward" type="number" value={taskReward} onChange={e => setTaskReward(e.target.value)} />
          <AdminSelect label="Category" value={taskCategory} onChange={setTaskCategory} options={taskTypeOptions} placeholder="Choose task type" />
          <AdminSelect label="Goal Type" value={taskGoalType} onChange={setTaskGoalType} options={goalOptions} placeholder="Choose goal type" />
          <AdminInput label="Goal Amount" type="number" value={taskGoalAmount} onChange={e => setTaskGoalAmount(e.target.value)} placeholder="e.g. 5" />
          <button onClick={createTask} className="bg-blue-600 hover:bg-blue-700 w-full py-2 rounded-md font-bold">Create Task</button>
        </section>
        )}
        {activeTab === 'achievements' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl space-y-4">
          <h2 className="text-xl font-semibold text-emerald-300">Create achievement</h2>
          <AdminInput label="Title" value={achievementTitle} onChange={e => setAchievementTitle(e.target.value)} />
          <AdminInput label="Description" value={achievementDescription} onChange={e => setAchievementDescription(e.target.value)} />
          <AdminSelect label="Criteria" value={achievementCriteria} onChange={setAchievementCriteria} options={goalOptions} placeholder="Choose achievement criteria" />
          <AdminInput label="Threshold" type="number" value={achievementThreshold} onChange={e => setAchievementThreshold(e.target.value)} />
          <AdminInput label="Reward Value" value={achievementRewardValue} onChange={e => setAchievementRewardValue(e.target.value)} />
          <StyledFileInput
            label="Achievement icon"
            value={achievementIcon}
            onChange={handleAchievementIconChange}
            previewAlt="Achievement icon preview"
          />
          <button onClick={createAchievement} className="bg-green-600 hover:bg-green-700 w-full py-2 rounded-md font-bold">Create Achievement</button>
        </section>
        )}
        {activeTab === 'store' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl space-y-4">
          <h2 className="text-xl font-semibold text-amber-300">Create store item</h2>
          <AdminInput label="Name" value={itemName} onChange={e => setItemName(e.target.value)} />
          <AdminSelect label="Item Type" value={itemType} onChange={setItemType} options={itemTypeOptions} placeholder="Choose item type" />
          <AdminInput label="Effect" value={itemEffect} onChange={e => setItemEffect(e.target.value)} />
          <AdminSelect label="Effect Type" value={itemEffectType} onChange={setItemEffectType} options={effectTypeOptions} placeholder="Choose effect type" />
          <AdminInput label="Effect Value" type="number" value={itemEffectValue} onChange={e => setItemEffectValue(e.target.value)} />
          <AdminInput label="Price" type="number" value={itemPrice} onChange={e => setItemPrice(e.target.value)} />
          <AdminInput label="Stock" type="number" value={itemStock} onChange={e => setItemStock(e.target.value)} />
          <StyledFileInput
            label="Store item image"
            value={itemImage}
            onChange={handleItemImageChange}
            previewAlt="Store item preview"
          />
          <button onClick={createItem} className="bg-yellow-600 hover:bg-yellow-700 w-full py-2 rounded-md font-bold">Create Store Item</button>
        </section>
        )}
        {activeTab === 'logs' && (
        <section className="rounded-[28px] border border-white/10 bg-white/[0.05] p-6 backdrop-blur-xl space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-semibold text-pink-300">Admin logs</h2>
            <div className="flex gap-2">
              {showLogs && (
                <Button variant="outline" onClick={fetchLogs} disabled={loadingLogs} aria-label="Reload activity logs" title="Reload activity logs">
                  <RefreshCcw size={17} className={loadingLogs ? 'animate-spin' : ''} aria-hidden="true" />
                </Button>
              )}
              <button onClick={() => setShowLogs(!showLogs)} className="bg-pink-600 hover:bg-pink-700 py-2 px-4 rounded-md font-bold text-sm">
                {showLogs ? 'Hide Logs' : 'Show Logs'}
              </button>
            </div>
          </div>

          {showLogs && (
            <div className="h-96 overflow-y-auto space-y-2 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-white/20 mt-4">
              {logs.length === 0 && (<div className="text-center text-white/45">No logs yet.</div>)}
              {logs.map((log, i) => (
                <div key={i} className="grid grid-cols-12 items-center rounded-[22px] border border-white/10 bg-white/[0.045] p-3 transition-colors hover:bg-white/[0.075]">
                  <div className="col-span-2"><span className="font-mono text-xs text-white/45">{new Date(log.timestamp).toLocaleTimeString()}</span></div>
                  <div className="col-span-10 flex items-center gap-3">
                    <div className={`w-2 h-2 rounded-full ${log.action.includes('Update') ? 'bg-green-500' : log.action.includes('Create') ? 'bg-blue-500' : 'bg-pink-500'}`} />
                    <div>
                      <span className="font-semibold text-pink-300">{log.action}</span>
                      <p className="mt-1 text-sm ">{log.details}</p>
                      <span className="mt-1 block text-xs ">Admin: {log.admin} • Target: {log.target}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        )}

      </div>
    </div>
  );
}

function StyledFileInput({ label, value, onChange, previewAlt }) {
  const previewSrc = value
    ? value.startsWith('http')
      ? value
      : `${API_BASE}${value}`
    : null;

  return (
    <div>
      <span className="mb-2 block text-sm font-medium text-white/80">{label}</span>
      <label className="group flex cursor-pointer items-center gap-4 rounded-2xl border border-white/10 bg-black/25 p-4 transition hover:border-white/20 hover:bg-white/[0.07]">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06]">
          {previewSrc ? (
            <img src={previewSrc} alt={previewAlt} className="h-full w-full object-cover" />
          ) : (
            <span className="text-xs uppercase tracking-[0.2em] text-white/35">Image</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-white">Upload image or GIF</div>
          <div className="mt-1 truncate text-sm text-white/45">
            {value || 'JPEG, PNG, WebP, or GIF. Same upload rules as profile/store images.'}
          </div>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white/75 transition group-hover:bg-white/10">
          Choose file
        </span>
        <input type="file" accept="image/*" onChange={onChange} className="sr-only" />
      </label>
    </div>
  );
}

function AdminSelect({ label, value, onChange, options, placeholder }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-white/80">{label}</span>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full appearance-none rounded-2xl border border-white/10 bg-black/30 px-4 py-3 pr-10 text-white outline-hidden transition focus:border-white/30 [&>option]:bg-slate-950 [&>option]:text-white"
        >
          <option value="">{placeholder}</option>
          {options.map(([optionValue, optionLabel]) => (
            <option key={optionValue} value={optionValue}>{optionLabel}</option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
      </div>
    </label>
  );
}
