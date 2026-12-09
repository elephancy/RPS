import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Package, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { API_BASE } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { CoinStepper, ConfirmDialog, SearchableSelect, StyledFileInput } from './AdminControls';

const goals = [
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
  ['itemsOwned', 'Items owned'],
  ['gamblingWon', 'Gambling won'],
  ['gamblingLost', 'Gambling lost'],
  ['marketTrades', 'Market trades'],
  ['dividendsClaimed', 'Dividends claimed'],
  ['portfolioPositions', 'Portfolio positions'],
  ['portfolioQuantity', 'Portfolio quantity'],
  ['prestigeLevel', 'Prestige level'],
  ['balance', 'Balance'],
].map(([value, label]) => ({ value, label }));
const categories = ['daily', 'weekly', 'bonus'].map((value) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1),
}));
const itemTypes = [
  { value: 'badge', label: 'Badge' },
  { value: 'power-up', label: 'Power-up' },
  { value: 'cosmetic', label: 'Cosmetic' },
];
const effects = [
  ['reward-multiplier', 'Reward multiplier'],
  ['extra-safe-click', 'Extra safe click'],
  ['mine-reduction', 'Mine reduction'],
  ['slots-luck', 'Slots luck'],
  ['cosmetic', 'Cosmetic'],
].map(([value, label]) => ({ value, label }));
const inputClass =
  'w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none placeholder:text-white/35 focus:border-cyan-300/50';
const panelClass = 'min-w-0 rounded-[28px] border border-white/10 bg-white/[0.035] p-5 sm:p-6';
const actionClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-300/20 bg-cyan-300/10 px-4 py-2 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-300/20 disabled:cursor-not-allowed disabled:opacity-40';
const names = { tasks: 'task', achievements: 'achievement', store: 'store item' };

function emptyForm() {
  return {
    title: '',
    description: '',
    reward: 100,
    type: 'daily',
    goalType: 'betsPlaced',
    goalAmount: 1,
    name: '',
    itemType: 'power-up',
    effect: '',
    effectType: 'reward-multiplier',
    effectValue: 1.5,
    price: 100,
    stock: 10,
  };
}

function TextField({ label, value, onChange, required = false }) {
  return (
    <label className="block space-y-2 text-sm text-white/75">
      <span>{label}</span>
      <input
        className={inputClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        maxLength={500}
      />
    </label>
  );
}

function numeric(value, label, minimum = 0) {
  const result = Number(value);
  if (value === '' || !Number.isFinite(result) || result < minimum)
    throw new Error(`${label} must be at least ${minimum}.`);
  return result;
}

export default function AdminContent({ section = 'tasks', onBadgeChange }) {
  const { token } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [image, setImage] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [edits, setEdits] = useState({});
  const name = names[section];
  const isStore = section === 'store';
  const isTask = section === 'tasks';

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const path = section === 'tasks' ? '/api/tasks/admin' : `/api/${section}`;
        const { data } = await axios.get(`${API_BASE}${path}`, { headers, signal });
        if (!signal?.aborted) {
          setItems(Array.isArray(data) ? data : data[section] || data.items || []);
        }
      } catch (err) {
        if (!signal?.aborted)
          setError(
            err.response?.status === 404
              ? `The server does not yet provide the ${name} management list.`
              : err.response?.data?.message || `Could not load ${section}.`
          );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [headers, section, name]
  );

  useEffect(() => {
    const controller = new AbortController();
    setItems([]);
    setForm(emptyForm());
    setImage(null);
    setImageUrl('');
    setSearch('');
    setEdits({});
    setDeleting(null);
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    onBadgeChange?.(items.length);
  }, [items.length, onBadgeChange]);

  const edit = (changes) => setForm((previous) => ({ ...previous, ...changes }));
  const visibleItems = items.filter((item) =>
    `${item.title || item.name || ''} ${item.description || ''} ${item.type || ''} ${item.criteria || item.goalType || ''}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const create = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      let payload;
      if (isStore) {
        payload = {
          name: form.name.trim(),
          type: form.itemType,
          effect: form.effect.trim(),
          effectType: form.effectType,
          effectValue: numeric(form.effectValue, 'Effect value'),
          price: numeric(form.price, 'Price'),
          stock: numeric(form.stock, 'Stock'),
        };
        if (!payload.name || !payload.effect)
          throw new Error('Enter a name and effect description.');
        if (!Number.isInteger(payload.stock)) throw new Error('Stock must be a whole number.');
        if (
          payload.effectType === 'reward-multiplier' &&
          (payload.effectValue <= 1 || payload.effectValue > 5)
        )
          throw new Error('Reward multiplier must be greater than 1 and at most 5.');
        if (
          !['reward-multiplier', 'cosmetic'].includes(payload.effectType) &&
          (!Number.isInteger(payload.effectValue) ||
            payload.effectValue < 1 ||
            payload.effectValue > 100)
        )
          throw new Error('This effect requires a whole number from 1 to 100.');
      } else if (isTask) {
        payload = {
          title: form.title.trim(),
          description: form.description.trim(),
          reward: numeric(form.reward, 'Reward', 1),
          type: form.type,
          goalType: form.goalType,
          goalAmount: numeric(form.goalAmount, 'Goal amount', 1),
        };
      } else {
        payload = {
          title: form.title.trim(),
          description: form.description.trim(),
          reward: numeric(form.reward, 'Reward'),
          criteria: form.goalType,
          threshold: numeric(form.goalAmount, 'Threshold', 1),
        };
      }
      let uploaded = imageUrl;
      if (image && !uploaded) {
        const body = new FormData();
        body.append('image', image);
        const { data } = await axios.post(`${API_BASE}/api/${section}/upload`, body, { headers });
        uploaded = data.url;
        if (!uploaded) throw new Error('The image upload did not return a URL.');
        setImageUrl(uploaded);
      }
      if (!isTask) payload[isStore ? 'image' : 'icon'] = uploaded;
      const { data } = await axios.post(`${API_BASE}/api/${section}/create`, payload, { headers });
      const created = data.task || data;
      setForm(emptyForm());
      setImage(null);
      setImageUrl('');
      if (created._id) setItems((previous) => [...previous, created]);
      toast.success(`${isStore ? 'Store item' : isTask ? 'Task' : 'Achievement'} created`);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || `Could not create ${name}.`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      await axios.delete(`${API_BASE}/api/${section}/${encodeURIComponent(deleting._id)}`, {
        headers,
      });
      setItems((previous) => previous.filter((item) => item._id !== deleting._id));
      setDeleting(null);
      toast.success(`${isStore ? 'Store item' : isTask ? 'Task' : 'Achievement'} deleted`);
    } catch (err) {
      toast.error(
        err.response?.status === 404
          ? `This server does not yet support deleting ${section}.`
          : err.response?.data?.message || `Could not delete ${name}.`
      );
    } finally {
      setBusy(false);
    }
  };

  const saveStoreItem = async (item) => {
    if (busy) return;
    setBusy(true);
    try {
      const draft = { ...item, ...edits[item._id] };
      const payload = {
        price: numeric(draft.price, 'Price'),
        stock: numeric(draft.stock, 'Stock'),
      };
      if (!Number.isInteger(payload.stock)) throw new Error('Stock must be a whole number.');
      const { data } = await axios.patch(
        `${API_BASE}/api/store/${encodeURIComponent(item._id)}`,
        payload,
        { headers }
      );
      setItems((previous) =>
        previous.map((row) =>
          row._id === item._id ? { ...row, ...payload, ...(data.item || data) } : row
        )
      );
      setEdits((previous) => {
        const next = { ...previous };
        delete next[item._id];
        return next;
      });
      toast.success('Store item updated');
    } catch (err) {
      toast.error(
        err.response?.status === 404
          ? 'This server does not yet support updating store items.'
          : err.response?.data?.message || err.message || 'Could not update store item.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <section className={panelClass} aria-labelledby="existing-content-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 id="existing-content-heading" className="text-lg font-bold">
            Existing Items{' '}
            <span className="ml-2 text-sm font-normal text-white/40">{items.length}</span>
          </h2>
          <button
            type="button"
            className={actionClass}
            onClick={() => load()}
            disabled={loading || busy}
            aria-label={`Reload ${section}`}
            title={`Reload ${section}`}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
        <label className="relative mt-5 block">
          <Search size={17} className="pointer-events-none absolute left-4 top-3.5 text-white/40" />
          <input
            aria-label={`Search ${section}`}
            className={`${inputClass} pl-11`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${section}`}
          />
        </label>
        {loading && (
          <p role="status" className="mt-5 text-sm text-white/50">
            Loading items…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-5 rounded-2xl border border-rose-300/20 bg-rose-300/5 p-4 text-sm text-rose-100"
          >
            {error}
          </p>
        )}
        <div className="mt-5 max-h-[820px] space-y-3 overflow-y-auto pr-1">
          {visibleItems.map((item) => {
            const draft = { ...item, ...edits[item._id] };
            const picture = item.image || item.icon;
            return (
              <article
                key={item._id}
                className="rounded-2xl border border-white/10 bg-black/20 p-4"
              >
                <div className="flex items-start gap-3">
                  {picture ? (
                    <img
                      src={picture.startsWith('http') ? picture : `${API_BASE}${picture}`}
                      alt=""
                      className="h-11 w-11 rounded-xl object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-300/10 text-cyan-200">
                      <Package size={20} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold">{item.title || item.name}</h3>
                    <p className="mt-1 text-sm text-white/50">
                      {isStore
                        ? `${item.type} · ${Number(item.price || 0).toLocaleString()} coins`
                        : `${Number(item.reward || 0).toLocaleString()} coins · ${item.type || 'achievement'}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleting(item)}
                    disabled={busy}
                    aria-label={`Delete ${item.title || item.name}`}
                    title="Delete item"
                    className="rounded-xl p-2 text-white/35 transition hover:bg-rose-300/10 hover:text-rose-200 disabled:opacity-40"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                {item.description && (
                  <p className="mt-3 break-words text-sm text-white/60">{item.description}</p>
                )}
                {!isStore && (
                  <p className="mt-3 text-xs text-cyan-200/70">
                    {goals.find((goal) => goal.value === (item.goalType || item.criteria))?.label ||
                      item.goalType ||
                      item.criteria}{' '}
                    · {Number(item.goalAmount || item.threshold || 1).toLocaleString()}
                  </p>
                )}
                {isStore && (
                  <div className="mt-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <CoinStepper
                        label="Price"
                        value={draft.price}
                        min={0}
                        presets={[100, 500]}
                        onChange={(value) =>
                          setEdits((previous) => ({
                            ...previous,
                            [item._id]: { ...previous[item._id], price: value },
                          }))
                        }
                        disabled={busy}
                      />
                      <CoinStepper
                        label="Stock"
                        value={draft.stock}
                        min={0}
                        presets={[1, 10, 50]}
                        suffix="items"
                        onChange={(value) =>
                          setEdits((previous) => ({
                            ...previous,
                            [item._id]: { ...previous[item._id], stock: value },
                          }))
                        }
                        disabled={busy}
                      />
                    </div>
                    <button
                      type="button"
                      className={actionClass}
                      disabled={busy || !edits[item._id]}
                      onClick={() => saveStoreItem(item)}
                    >
                      Save price and stock
                    </button>
                  </div>
                )}
              </article>
            );
          })}
          {!loading && !error && !visibleItems.length && (
            <p className="py-8 text-center text-sm text-white/45">
              {items.length ? 'No matching items.' : 'No items created yet.'}
            </p>
          )}
        </div>
      </section>

      <section className={panelClass} aria-labelledby="create-content-heading">
        <h2 id="create-content-heading" className="text-lg font-bold">
          Create New
        </h2>
        <form onSubmit={create} className="mt-5 space-y-5">
          <fieldset disabled={busy} className="space-y-5">
            <TextField
              label={isStore ? 'Name' : 'Title'}
              value={isStore ? form.name : form.title}
              required
              onChange={(value) => edit({ [isStore ? 'name' : 'title']: value })}
            />
            {!isStore && (
              <label className="block space-y-2 text-sm text-white/75">
                <span>Description</span>
                <textarea
                  className={`${inputClass} min-h-24 resize-y`}
                  value={form.description}
                  onChange={(event) => edit({ description: event.target.value })}
                  required={isTask}
                  maxLength={2000}
                />
              </label>
            )}
            {isStore ? (
              <>
                <SearchableSelect
                  label="Item type"
                  value={form.itemType}
                  onChange={(value) =>
                    edit(
                      value === 'cosmetic'
                        ? { itemType: value, effectType: 'cosmetic', effectValue: 1 }
                        : { itemType: value }
                    )
                  }
                  options={itemTypes}
                  disabled={busy}
                  clearable={false}
                />
                <TextField
                  label="Effect description"
                  value={form.effect}
                  onChange={(value) => edit({ effect: value })}
                  required
                />
                <SearchableSelect
                  label="Effect type"
                  value={form.effectType}
                  onChange={(value) =>
                    edit(
                      value === 'cosmetic'
                        ? { effectType: value, itemType: 'cosmetic', effectValue: 1 }
                        : {
                            effectType: value,
                            effectValue: value === 'reward-multiplier' ? 1.5 : 1,
                            ...(form.itemType === 'cosmetic' ? { itemType: 'power-up' } : {}),
                          }
                    )
                  }
                  options={effects}
                  disabled={busy}
                  clearable={false}
                />
                <CoinStepper
                  label="Effect value"
                  value={form.effectValue}
                  step={form.effectType === 'reward-multiplier' ? 0.1 : 1}
                  min={form.effectType === 'reward-multiplier' ? 1.1 : 0}
                  max={form.effectType === 'reward-multiplier' ? 5 : 100}
                  presets={form.effectType === 'reward-multiplier' ? [0.1, 0.5, 1] : [1, 5, 10]}
                  suffix="value"
                  onChange={(value) => edit({ effectValue: value })}
                  disabled={busy || form.effectType === 'cosmetic'}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <CoinStepper
                    label="Price"
                    value={form.price}
                    min={0}
                    onChange={(value) => edit({ price: value })}
                    disabled={busy}
                  />
                  <CoinStepper
                    label="Stock"
                    value={form.stock}
                    min={0}
                    suffix="items"
                    presets={[1, 10, 50]}
                    onChange={(value) => edit({ stock: value })}
                    disabled={busy}
                  />
                </div>
              </>
            ) : (
              <>
                {isTask && (
                  <SearchableSelect
                    label="Category"
                    value={form.type}
                    onChange={(value) => edit({ type: value })}
                    options={categories}
                    disabled={busy}
                    clearable={false}
                  />
                )}
                <SearchableSelect
                  label={isTask ? 'Goal type' : 'Criteria'}
                  value={form.goalType}
                  onChange={(value) => edit({ goalType: value })}
                  options={goals}
                  disabled={busy}
                  clearable={false}
                />
                <CoinStepper
                  label={isTask ? 'Goal amount' : 'Threshold'}
                  value={form.goalAmount}
                  min={1}
                  suffix="total"
                  presets={[1, 5, 10, 100]}
                  onChange={(value) => edit({ goalAmount: value })}
                  disabled={busy}
                />
                <CoinStepper
                  label="Reward"
                  value={form.reward}
                  min={isTask ? 1 : 0}
                  onChange={(value) => edit({ reward: value })}
                  disabled={busy}
                />
              </>
            )}
            {!isTask && (
              <StyledFileInput
                label={isStore ? 'Store item image' : 'Achievement icon'}
                value={image}
                onChange={(file) => {
                  setImage(file);
                  setImageUrl('');
                }}
              />
            )}
            <button type="submit" className={`${actionClass} w-full py-3`} disabled={busy}>
              <Plus size={17} />
              {busy ? 'Saving…' : `Create ${name}`}
            </button>
          </fieldset>
        </form>
      </section>
      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${name}?`}
        description={`Permanently remove “${deleting?.title || deleting?.name || ''}”? This action cannot be undone.`}
        confirmLabel="Delete item"
        onConfirm={remove}
        onClose={() => setDeleting(null)}
        busy={busy}
      />
    </div>
  );
}
