import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BadgeCheck, Bomb, CircleDot, Coins, Crown, Dice5, Gamepad2, ListChecks, Package, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { API_BASE } from '../../api';
import { BailoutButton, HudBalance } from '../../components/Navbar';
import ItemMark from '../../components/ItemMark';
import { ActionButton, PageFrame } from '../../components/ui/page';
import { useAuth } from '../../context/AuthContext';
import { getImageUrl } from '../../utils/getImageUrl';
import { ActivityTicker, useActivityFeed } from '../core/Home';
import { CairoCountdown, getReactionStandings, ReactionName, useReactionBoard } from '../features/Leaderboard';

const reactionLink = '/leaderboard?tab=reactions';
const jumps = [
  ['/games', 'Play Arcade', Gamepad2],
  ['/games/casino?game=crash', 'Casino', Dice5],
  ['/games/minefield', 'Minefield', Bomb],
  ['/market', 'Market', TrendingUp],
  ['/bets', 'Daily Group Markets', ListChecks],
  [reactionLink, 'Reaction Crown', Crown],
];
const sections = ['Overview', 'Inventory & Badges', 'Transfers & Trades'];
const activeStatuses = ['pending', 'responded'];
const inputClass = 'w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white focus:border-cyan-200/50';

async function request(path, token, { body, method = 'GET', signal } = {}) {
  const res = await fetch(API_BASE + '/api/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'The request could not be completed.');
  return data;
}

function PanelLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 text-sm font-semibold text-cyan-100 hover:underline">{children} <ArrowUpRight size={13} aria-hidden="true" /></Link>;
}

function InventoryImage({ image, name }) {
  return image
    ? <img src={getImageUrl(image)} alt="" className="h-9 w-9 shrink-0 rounded-lg object-contain" />
    : <ItemMark name={name} className="h-9 w-9 shrink-0 text-xs" />;
}

function InventoryPanel({ inventory, badges, effects, ready, onUse, onOpen, usingItem }) {
  return (
    <section className="glass-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Package size={18} className="text-indigo-200" aria-hidden="true" /> Your Inventory &amp; Badges</h2>
        {onOpen ? (
          <button type="button" className="text-sm font-semibold text-cyan-100 hover:underline" onClick={onOpen}>View collection</button>
        ) : <PanelLink to="/store">Open store</PanelLink>}
      </div>
      {!ready ? <p className="text-sm text-white/65">Inventory details are unavailable.</p> : (
        <>
          {inventory.length ? (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(onOpen ? inventory.slice(0, 3) : inventory).map(item => (
                <li key={item._id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-2.5">
                  <InventoryImage image={item.image} name={item.name} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{item.name} <span className="text-white/60">×{item.quantity}</span></p>
                    {!onOpen && item.effect && <p className="text-xs text-white/65">{item.effect}</p>}
                  </div>
                  {!onOpen && item.effectType && <ActionButton type="button" variant="cyan" disabled={usingItem} className="shrink-0 !px-2.5 !py-1.5" onClick={() => onUse(item._id)}>Use</ActionButton>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-white/65">No inventory items yet.</p>}
          <div className="flex flex-wrap gap-1.5">
            {(onOpen ? badges.slice(0, 4) : badges).map((badge, index) => (
              onOpen ? (
                <span key={badge.name ?? index} className="inline-flex items-center gap-1 rounded-full bg-pink-300/10 px-2.5 py-1 text-xs text-pink-100">
                  <BadgeCheck size={14} aria-hidden="true" /> {badge.name}
                </span>
              ) : (
                <details key={badge.name ?? index} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
                  <summary className="cursor-pointer font-semibold text-pink-100">{badge.name}</summary>
                  {badge.description && <p className="mt-1 text-white/70">{badge.description}</p>}
                </details>
              )
            ))}
            {!badges.length && <p className="text-sm text-white/65">No badges unlocked yet.</p>}
          </div>
          {effects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-100">
              <strong>Active boosts</strong>
              {effects.map((effect, index) => (
                <span key={effect._id ?? index} className="rounded-full bg-amber-400/10 px-2 py-1">{effect.effectType?.replaceAll('-', ' ')}</span>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RecentReactions({ data, loading }) {
  const leaders = getReactionStandings(data).filter(entry => entry.todayReacts > 0).slice(0, 5);
  return (
    <section className="glass-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Crown size={18} className="text-amber-200" aria-hidden="true" /> Today’s Reaction Crown</h2>
        <PanelLink to={reactionLink}>Full board</PanelLink>
      </div>
      {leaders.length ? (
        <ol className="divide-y divide-white/10">
          {leaders.map((entry, index) => (
            <li key={entry.participantKey ?? entry._id ?? index} className={'flex items-center gap-2 px-1 py-1.5 text-sm ' + (index === 0 ? 'bg-amber-400/10' : '')}>
              <span className="w-6 shrink-0 font-bold text-amber-100">#{entry.rank}</span>
              <span className="min-w-0 flex-1 break-words"><ReactionName entry={entry} rank={index + 1} /></span>
              <span className="shrink-0 tabular-nums text-white/70">{Number(entry.todayReacts).toLocaleString()} reacts</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-white/65">{data ? 'No reactions today yet.' : loading ? 'Loading today’s standings…' : 'Today’s standings are unavailable.'}</p>}
      {data?.nextResetAt && <div className="mt-2 text-xs text-amber-100"><CairoCountdown nextResetAt={data.nextResetAt} /></div>}
    </section>
  );
}

function SendCoins({ token }) {
  const { syncBalance } = useAuth();
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [matches, setMatches] = useState([]);
  const [showMatches, setShowMatches] = useState(false);
  const [sending, setSending] = useState(false);
  const username = recipient.trim();
  const netAmount = Math.floor(Number(amount) * 0.95);

  useEffect(() => {
    if (!showMatches || username.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await request('user/search?q=' + encodeURIComponent(username), token, { signal: controller.signal });
        if (!controller.signal.aborted) setMatches(Array.isArray(data) ? data : []);
      } catch {
        if (!controller.signal.aborted) setMatches([]);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showMatches, username, token]);

  async function send(event) {
    event.preventDefault();
    if (sending || !username) return;
    setSending(true);
    try {
      const data = await request('user/send-money', token, {
        method: 'POST',
        body: { recipientUsername: username, amount: Number(amount) },
      });
      if (localStorage.getItem('token') !== token) return;
      syncBalance(data.balance ?? data.newBalance);
      const received = data.received ?? netAmount;
      toast.success(`${username} received ${received.toLocaleString()} ${received === 1 ? 'coin' : 'coins'}.`);
      setRecipient('');
      setAmount('');
      setShowMatches(false);
    } catch (error) {
      toast.error(error.message || 'Transfer failed.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="glass-card p-4">
      <h2 className="mb-3 text-lg font-black">Send Coins</h2>
      <form onSubmit={send} className="grid items-start gap-3 sm:grid-cols-[1fr_9rem_auto]">
        <div>
          <label htmlFor="send-recipient" className="mb-1 block text-sm text-white/75">Recipient</label>
          <input id="send-recipient" className={inputClass} value={recipient} onChange={event => {
            setRecipient(event.target.value);
            setMatches([]);
            setShowMatches(true);
          }} autoComplete="off" required />
          {showMatches && matches.length > 0 && (
            <ul className="mt-1 divide-y divide-white/10 rounded-xl border border-white/10">
              {matches.map(match => (
                <li key={match._id ?? match.username}>
                  <button type="button" onClick={() => {
                    setRecipient(match.username);
                    setShowMatches(false);
                  }} className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-white/10">
                    <span>{match.username}{match.isBot ? ' · bot' : ''}</span>
                    <span className="text-white/60">{Number(match.balance ?? 0).toLocaleString()} coins</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <label htmlFor="send-amount" className="mb-1 block text-sm text-white/75">Coins</label>
          <input id="send-amount" aria-describedby="send-fee" className={inputClass} type="number" min="2" step="1" value={amount} onChange={event => setAmount(event.target.value)} required />
        </div>
        <ActionButton type="submit" variant="emerald" disabled={sending} className="sm:mt-6 !py-2">{sending ? 'Sending…' : 'Send'}</ActionButton>
        <p id="send-fee" className="text-xs text-white/65 sm:col-span-3">
          Recipient gets 95% of the amount, rounded down.{netAmount > 0 && ` They’ll receive ${netAmount.toLocaleString()} ${netAmount === 1 ? 'coin' : 'coins'}.`}
        </p>
      </form>
    </section>
  );
}

function ItemPicker({ inventory, locked, values, onChange }) {
  if (!inventory.length) return <p className="text-sm text-white/60">No items in your inventory.</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {inventory.map(item => {
        const reserved = locked.get(item._id) ?? 0;
        const available = Math.max(0, item.quantity - reserved);
        return (
          <label key={item._id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-2">
            <InventoryImage image={item.image} name={item.name} />
            <span className="min-w-0 flex-1 break-words text-sm">
              {item.name}
              <span className="block text-xs text-white/65">{available} available{reserved > 0 ? ' · ' + reserved + ' locked' : ''}</span>
            </span>
            <input
              aria-label={item.name + ' quantity'}
              type="number"
              min="0"
              max={available}
              step="1"
              disabled={available === 0}
              value={Math.min(values[item._id] ?? 0, available)}
              onChange={event => onChange(previous => ({ ...previous, [item._id]: Math.min(Math.max(0, Math.floor(Number(event.target.value))), available) }))}
              className="w-14 rounded-lg border border-white/10 bg-black/25 px-2 py-1.5 text-sm disabled:opacity-40"
            />
          </label>
        );
      })}
    </div>
  );
}

function tradeItems(values, inventory, locked) {
  return inventory.map(item => ({
    itemId: item._id,
    quantity: Math.min(values[item._id] ?? 0, item.quantity - (locked.get(item._id) ?? 0)),
  })).filter(item => item.quantity > 0);
}

function TradeContents({ items, label }) {
  if (!items?.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-white/65">{label}</p>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item, index) => (
          <li key={item._id ?? index} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
            <InventoryImage image={item.image} name={item.name} />
            <span>{item.name} ×{item.quantity}<span className="block text-white/55">{Number(item.price ?? 0).toLocaleString()} coins</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TradeCard({ trade, incoming, inventory, locked, busy, onUpdate }) {
  const [response, setResponse] = useState({});
  const pending = trade.status === 'pending';
  const responded = trade.status === 'responded';
  const other = incoming ? trade.fromUser : trade.toUser;
  // Mutations can return user IDs, so retain the names from the populated trade list.
  const username = other?.username || 'Unknown player';
  const path = 'trades/' + trade._id;

  return (
    <article className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <h4 className="font-semibold">{incoming ? 'From ' : 'To '}{username}</h4>
        <span className="capitalize text-white/65">{trade.status}</span>
      </div>
      <TradeContents items={trade.fromItems} label="Offered items" />
      <TradeContents items={trade.toItems} label={incoming ? 'Your response' : 'Their response'} />
      {pending && incoming && <ItemPicker inventory={inventory} locked={locked} values={response} onChange={setResponse} />}
      {(pending || responded) && (
        <div className="flex flex-wrap gap-2">
          {pending && incoming && (
            <>
              <ActionButton type="button" variant="emerald" disabled={busy} onClick={() => onUpdate(path + '/respond', { action: 'accept', toItems: tradeItems(response, inventory, locked) })}>Accept</ActionButton>
              <ActionButton type="button" variant="rose" disabled={busy} onClick={() => onUpdate(path + '/respond', { action: 'deny', toItems: [] })}>Deny</ActionButton>
            </>
          )}
          {responded && !incoming && <ActionButton type="button" variant="emerald" disabled={busy} onClick={() => onUpdate(path + '/finalize')}>Finalize</ActionButton>}
          <ActionButton type="button" variant="rose" disabled={busy} onClick={() => onUpdate(path + '/cancel')}>Cancel</ActionButton>
        </div>
      )}
    </article>
  );
}

function ItemTrades({ token, inventory }) {
  const { refreshUser } = useAuth();
  const [incomingTrades, setIncomingTrades] = useState([]);
  const [outgoingTrades, setOutgoingTrades] = useState([]);
  const [recipient, setRecipient] = useState('');
  const [selectedItems, setSelectedItems] = useState({});
  const [activeOnly, setActiveOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mutation = useRef(false);

  const loadTrades = useCallback(async signal => {
    try {
      const data = await request('trades', token, { signal });
      if (signal?.aborted) return;
      setIncomingTrades(data.incoming ?? []);
      setOutgoingTrades(data.outgoing ?? []);
      setError('');
    } catch (err) {
      if (!signal?.aborted) setError(err.message || 'Could not load trades.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    loadTrades(controller.signal);
    return () => controller.abort();
  }, [loadTrades]);

  const locked = new Map();
  function addLocked(trades, field) {
    trades.filter(trade => activeStatuses.includes(trade.status)).forEach(trade => {
      for (const { item, quantity } of trade[field] ?? []) {
        const id = item?._id ?? item;
        if (id) locked.set(id, (locked.get(id) ?? 0) + quantity);
      }
    });
  }
  addLocked(outgoingTrades, 'fromItems');
  addLocked(incomingTrades, 'toItems');

  async function updateTrade(path, body) {
    if (mutation.current) return false;
    mutation.current = true;
    setBusy(true);
    try {
      await request(path, token, { method: 'POST', body });
      if (localStorage.getItem('token') !== token) return false;
      await Promise.all([loadTrades(), refreshUser()]);
      return true;
    } catch (err) {
      toast.error(err.message || 'Trade could not be updated.');
      return false;
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  async function createTrade(event) {
    event.preventDefault();
    const fromItems = tradeItems(selectedItems, inventory, locked);
    if (!recipient.trim() || !fromItems.length) {
      toast.error('Choose a recipient and at least one item.');
      return;
    }
    if (await updateTrade('trades/request', { toUsername: recipient.trim(), fromItems })) {
      setSelectedItems({});
      setRecipient('');
      toast.success('Trade sent');
    }
  }

  return (
    <section className="glass-card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-black">Item Trades</h2>
        <label className="flex items-center gap-2 text-sm text-white/70">
          <input type="checkbox" checked={activeOnly} onChange={event => setActiveOnly(event.target.checked)} /> Active trades only
        </label>
      </div>
      {loading && <p role="status" className="text-sm text-white/65">Loading trades…</p>}
      {error && <p role="alert" className="text-sm text-rose-200">{error} <button type="button" onClick={() => loadTrades()} className="font-semibold underline">Retry</button></p>}
      <form onSubmit={createTrade} className="space-y-2">
        <label className="block max-w-sm text-sm text-white/75">
          Trade recipient
          <input className={inputClass + ' mt-1'} value={recipient} onChange={event => setRecipient(event.target.value)} autoComplete="off" required />
        </label>
        <ItemPicker inventory={inventory} locked={locked} values={selectedItems} onChange={setSelectedItems} />
        <ActionButton type="submit" disabled={busy || loading || Boolean(error)} variant="cyan">Create trade</ActionButton>
      </form>
      <div className="grid gap-4 xl:grid-cols-2">
        {[{ incoming: true, trades: incomingTrades }, { incoming: false, trades: outgoingTrades }].map(({ incoming, trades }) => {
          const visible = activeOnly ? trades.filter(trade => activeStatuses.includes(trade.status)) : trades;
          return (
            <section key={String(incoming)} className="space-y-2">
              <h3 className="font-bold">{incoming ? 'Incoming trades' : 'Outgoing trades'}</h3>
              {visible.map(trade => <TradeCard key={trade._id} trade={trade} incoming={incoming} inventory={inventory} locked={locked} busy={busy} onUpdate={updateTrade} />)}
              {!visible.length && !loading && !error && <p className="text-sm text-white/65">{activeOnly ? 'No active trades.' : 'No trades yet.'}</p>}
            </section>
          );
        })}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { token, user, refreshUser } = useAuth();
  const userData = Array.isArray(user?.inventory) ? user : null;
  const balance = userData?.balance ?? user?.balance ?? 0;
  const [section, setSection] = useState(sections[0]);
  const [openedTransfers, setOpenedTransfers] = useState(false);
  const [usingItem, setUsingItem] = useState(false);
  const { data: reactions, loading: reactionsLoading } = useReactionBoard();
  const feed = useActivityFeed(token);
  const badges = feed?.badges ?? {};
  const inventory = (userData?.inventory ?? [])
    .filter(entry => entry.item?._id)
    .map(entry => ({ ...entry.item, quantity: entry.quantity ?? 1 }));
  const collection = {
    inventory,
    badges: userData?.badges ?? [],
    effects: userData?.activeEffects ?? [],
    ready: Boolean(userData),
  };

  useEffect(() => {
    if (token) refreshUser();
  }, [token, refreshUser]);

  async function useItem(id) {
    if (usingItem) return;
    setUsingItem(true);
    try {
      const result = await request('store/consume/' + id, token, { method: 'POST' });
      toast.success(result.message || 'Item activated');
      await refreshUser();
    } catch (err) {
      toast.error(err.message || 'Could not use item.');
    } finally {
      setUsingItem(false);
    }
  }

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(ellipse_at_top_left,#233b2f_0%,#111d18_42%,#0a1110_85%)]">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="glass-card-strong flex flex-wrap items-end justify-between gap-4 p-4 sm:p-6">
          <div>
            <p className="text-sm font-semibold text-white/65">{user?.username}</p>
            <h1 className="text-3xl font-black tracking-tight sm:text-5xl">Dashboard</h1>
          </div>
          <div className="min-w-0" title={balance.toLocaleString() + ' coins'}>
            <div className="flex items-center gap-2 text-2xl font-black text-amber-100 sm:text-3xl">
              <Coins size={22} aria-hidden="true" />
              <HudBalance value={balance} suffix="coins" />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Link to="/games/spinner" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-400/20">
                <CircleDot size={15} aria-hidden="true" />
                {badges.readySpinners > 0 ? badges.readySpinners + ' Ready Spinners' : 'Spinner'}
              </Link>
              <Link to="/tasks" className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300/20 bg-cyan-400/10 px-3 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-400/20">
                <ListChecks size={15} aria-hidden="true" />
                {badges.readyTasks > 0 ? badges.readyTasks + ' Ready Tasks' : 'Tasks'}
              </Link>
              <BailoutButton eligible={Boolean(badges.canBailout && balance < 50)} />
            </div>
          </div>
        </header>

        <nav aria-label="Quick jumps" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {jumps.map(([to, label, Icon]) => (
            <Link key={to} to={to} className="glass-card flex min-w-0 items-center gap-2 p-3 text-sm font-bold transition-colors hover:border-pink-200/35">
              <Icon size={17} className="shrink-0 text-pink-200" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>

        <div role="group" aria-label="Dashboard sections" className="flex flex-wrap gap-1.5">
          {sections.map(label => (
            <button type="button" aria-pressed={section === label} key={label} onClick={() => {
              setSection(label);
              if (label === sections[2]) setOpenedTransfers(true);
            }} className={'rounded-full border px-3 py-2 text-sm font-bold transition-colors ' + (
              section === label ? 'border-cyan-200/30 bg-cyan-300/15 text-cyan-50' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
            )}>{label}</button>
          ))}
        </div>

        {section === sections[0] && (
          <>
            <div className="grid gap-3 lg:grid-cols-2">
              <RecentReactions data={reactions} loading={reactionsLoading} />
              <ActivityTicker feed={feed} compact />
            </div>
            <InventoryPanel {...collection} onOpen={() => setSection(sections[1])} />
            {(userData?.currentBets?.length > 0) && (
              <section className="glass-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold">Active Bets</h2>
                  <PanelLink to="/bets">View bets</PanelLink>
                </div>
                <ul className="mt-2 divide-y divide-white/10">
                  {userData.currentBets.map(bet => (
                    <li key={bet._id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-sm">
                      <span>{bet.title}</span>
                      <span className="text-white/65">{bet.result || bet.predictions?.filter(prediction => prediction.user === userData.userId).map(prediction => prediction.choice + ' · ' + prediction.amount + ' coins').join(', ') || 'Pending'}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <nav aria-label="More account links" className="flex flex-wrap gap-x-4 gap-y-2 px-1 pb-2">
              <PanelLink to="/achievements">Achievements</PanelLink>
              <PanelLink to="/services">Services</PanelLink>
              <PanelLink to="/bets/parlay">Parlay</PanelLink>
              <PanelLink to="/requests/bets">Bet Requests</PanelLink>
              <PanelLink to="/onboarding">Onboarding</PanelLink>
            </nav>
          </>
        )}

        {section === sections[1] && <InventoryPanel {...collection} onUse={useItem} usingItem={usingItem} />}
        {openedTransfers && (
          <div className="space-y-4" hidden={section !== sections[2]}>
            <SendCoins token={token} />
            <ItemTrades token={token} inventory={inventory} />
          </div>
        )}
      </div>
    </PageFrame>
  );
}
