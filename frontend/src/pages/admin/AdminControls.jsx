import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ImagePlus, Minus, Plus, Search, X } from 'lucide-react';
import { nextCairoMidnight } from './cairoTime.mjs';

const inputClass =
  'w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/10 disabled:cursor-not-allowed disabled:opacity-50';
const chipClass =
  'rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-white/70 transition hover:border-cyan-300/30 hover:bg-cyan-300/10 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 disabled:opacity-40';

export function SearchableSelect({
  label,
  value,
  onChange,
  options = [],
  placeholder = 'Select an option',
  disabled = false,
  clearable = true,
}) {
  const id = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  const search = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = options.find((option) => String(option.value) === String(value));
  const filtered = useMemo(
    () =>
      options.filter((option) => String(option.label).toLowerCase().includes(query.toLowerCase())),
    [options, query]
  );
  const hasValue = value !== '' && value !== undefined && value !== null;

  useEffect(() => {
    if (!open) return undefined;
    search.current?.focus();
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function choose(option) {
    onChange(option.value);
    setOpen(false);
    trigger.current?.focus();
  }

  function toggle() {
    setQuery('');
    setActiveIndex(0);
    setOpen((current) => !current);
  }

  function keyboard(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => Math.max(0, Math.min(filtered.length - 1, index + direction)));
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (filtered[activeIndex]) choose(filtered[activeIndex]);
    }
  }

  useEffect(() => {
    if (open)
      document.getElementById(`${id}-option-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, id, open]);

  return (
    <div
      ref={root}
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {label && (
        <label
          id={`${id}-label`}
          htmlFor={`${id}-trigger`}
          className="mb-2 block text-xs font-medium text-white/65"
        >
          {label}
        </label>
      )}
      <div className="relative">
        <button
          ref={trigger}
          id={`${id}-trigger`}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          onClick={toggle}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setQuery('');
              setActiveIndex(0);
              setOpen(true);
            }
          }}
          className={`${inputClass} flex items-center justify-between gap-2 text-left ${hasValue && clearable ? 'pr-16' : ''}`}
        >
          <span className={`truncate ${selected ? '' : 'text-white/40'}`}>
            {selected?.label ?? (hasValue ? String(value) : placeholder)}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`shrink-0 text-white/45 transition ${open ? 'rotate-180' : ''}`}
          />
        </button>
        {hasValue && clearable && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('')}
            aria-label={`Clear ${label || 'selection'}`}
            className="absolute right-8 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <X size={14} />
          </button>
        )}
      </div>
      {open && !disabled && (
        <div className="absolute z-40 mt-2 w-full min-w-[180px] overflow-hidden rounded-xl border border-white/15 bg-slate-950/95 shadow-2xl shadow-black/50 backdrop-blur-xl">
          <div className="relative border-b border-white/10 p-2">
            <Search
              size={14}
              className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-white/40"
              aria-hidden="true"
            />
            <input
              ref={search}
              role="combobox"
              aria-label={`Search ${label || 'options'}`}
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls={`${id}-options`}
              aria-activedescendant={
                filtered[activeIndex] ? `${id}-option-${activeIndex}` : undefined
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={keyboard}
              className={`${inputClass} py-2 pl-9`}
              placeholder="Search options..."
            />
          </div>
          <ul
            id={`${id}-options`}
            role="listbox"
            aria-label={label || 'Options'}
            className="max-h-60 overflow-y-auto p-1.5"
          >
            {filtered.map((option, index) => (
              <li
                key={option.value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={String(option.value) === String(value)}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm ${index === activeIndex ? 'bg-cyan-300/10 text-cyan-100' : 'text-white/75'}`}
              >
                <span>{option.label}</span>
                {String(option.value) === String(value) && (
                  <Check size={15} className="shrink-0 text-cyan-300" aria-hidden="true" />
                )}
              </li>
            ))}
            {!filtered.length && (
              <li className="px-3 py-4 text-sm text-white/40">No matching options.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function formatNumber(value) {
  if (value === '' || value === undefined || value === null) return '';
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? numeric.toLocaleString(undefined, { maximumFractionDigits: 8 })
    : '';
}

export function CoinStepper({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  presets = [100, 500, 1000, 5000],
  suffix = 'coins',
  disabled = false,
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatNumber(value));
  useEffect(() => {
    if (!focused) setDraft(formatNumber(value));
  }, [focused, value]);

  function bounded(number) {
    return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));
  }

  function adjust(delta) {
    const next = bounded(Number((Number(value || 0) + delta).toFixed(8)));
    setDraft(focused ? String(next) : formatNumber(next));
    onChange(next);
  }

  return (
    <div className="min-w-0">
      {label && (
        <label htmlFor={id} className="mb-2 block text-xs font-medium text-white/65">
          {label}
        </label>
      )}
      <div className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-black/20 focus-within:border-cyan-300/50 focus-within:ring-2 focus-within:ring-cyan-300/10">
        <button
          type="button"
          disabled={disabled || (min !== undefined && Number(value) <= min)}
          onClick={() => adjust(-Number(step))}
          aria-label={`Decrease ${label || suffix || 'value'}`}
          className="p-3 text-white/55 transition hover:bg-white/5 hover:text-cyan-100 disabled:opacity-30"
        >
          <Minus size={15} />
        </button>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={draft}
          disabled={disabled}
          aria-label={label || suffix || 'Amount'}
          onFocus={() => {
            setFocused(true);
            setDraft(value === '' ? '' : String(value ?? ''));
          }}
          onChange={(event) => {
            const next = event.target.value.replace(/,/g, '');
            if (!/^-?\d*(\.\d*)?$/.test(next)) return;
            setDraft(next);
            if (next === '') onChange('');
            else if (Number.isFinite(Number(next))) onChange(Number(next));
          }}
          onBlur={() => {
            setFocused(false);
            const typed = draft.replace(/,/g, '');
            if (!typed || !Number.isFinite(Number(typed))) {
              setDraft(formatNumber(value));
              return;
            }
            const next = bounded(Number(typed));
            setDraft(formatNumber(next));
            if (next !== value) onChange(next);
          }}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-center text-sm font-semibold tabular-nums text-white outline-none [appearance:textfield] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        {suffix && <span className="pr-2 text-xs text-white/35">{suffix}</span>}
        <button
          type="button"
          disabled={disabled || (max !== undefined && Number(value) >= max)}
          onClick={() => adjust(Number(step))}
          aria-label={`Increase ${label || suffix || 'value'}`}
          className="p-3 text-white/55 transition hover:bg-white/5 hover:text-cyan-100 disabled:opacity-30"
        >
          <Plus size={15} />
        </button>
      </div>
      {presets.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {presets.map((amount) => (
            <button
              key={amount}
              type="button"
              disabled={disabled}
              onClick={() => adjust(Number(amount))}
              className={chipClass}
            >
              {Number(amount) > 0 ? '+' : ''}
              {Math.abs(Number(amount)) >= 1000 ? `${Number(amount) / 1000}k` : amount}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ToggleSwitch({ label, description, checked, onChange, disabled = false }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <label
          id={`${id}-label`}
          htmlFor={id}
          className="cursor-pointer text-sm font-medium text-white/85"
        >
          {label}
        </label>
        {description && (
          <p id={`${id}-description`} className="mt-1 text-xs leading-relaxed text-white/45">
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'border-cyan-300/50 bg-cyan-300/30' : 'border-white/15 bg-white/10'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full shadow transition-transform duration-200 motion-reduce:transition-none ${checked ? 'left-0.5 translate-x-5 bg-cyan-100' : 'left-0.5 translate-x-0 bg-white/60'}`}
        />
      </button>
    </div>
  );
}

function localDateTime(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function DateTimePresets({ label = 'Deadline', value, onChange }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-medium text-white/65">
        {label}
      </label>
      <input
        id={id}
        type="datetime-local"
        value={value || ''}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} [color-scheme:dark]`}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[1, 6, 24].map((hours) => (
          <button
            key={hours}
            type="button"
            onClick={() => onChange(localDateTime(new Date(Date.now() + hours * 3_600_000)))}
            className={chipClass}
          >
            +{hours}h
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(localDateTime(new Date(nextCairoMidnight())))}
          className={chipClass}
        >
          Cairo Midnight
        </button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  onClose,
  busy = false,
}) {
  const id = useId();
  const dialog = useRef(null);
  const closeCallback = useRef(onClose);
  closeCallback.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.querySelector('button')?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) closeCallback.current();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.stopPropagation();
            closeCallback.current();
          }
          if (event.key !== 'Tab') return;
          const elements = [
            ...dialog.current.querySelectorAll(
              'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'
            ),
          ];
          if (!elements.length) {
            event.preventDefault();
            dialog.current.focus();
            return;
          }
          const first = elements[0];
          const last = elements[elements.length - 1];
          if (
            event.shiftKey &&
            (document.activeElement === first || document.activeElement === dialog.current)
          ) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        className="w-full max-w-md rounded-3xl border border-white/15 bg-slate-950 p-6 shadow-2xl shadow-black/60"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={`${id}-title`} className="text-xl font-semibold text-white">
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close confirmation"
            className="rounded-lg p-1 text-white/45 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
          >
            <X size={20} />
          </button>
        </div>
        <div id={`${id}-description`} className="mt-3 text-sm leading-relaxed text-white/60">
          {description}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/75 transition hover:bg-white/5 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-xl border border-rose-300/30 bg-rose-400/15 px-4 py-2.5 text-sm font-semibold text-rose-100 transition hover:bg-rose-400/25 disabled:opacity-40"
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function StyledFileInput({ label = 'Image', value, onChange }) {
  const id = useId();
  const input = useRef(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!value) {
      setPreview('');
      if (input.current) input.current.value = '';
      return undefined;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  function pick(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.');
      return;
    }
    setError('');
    onChange(file);
  }

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-medium text-white/65">
        {label}
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(event) => pick(event.target.files?.[0])}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          pick(event.dataTransfer.files?.[0]);
        }}
        className={`flex min-h-32 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed p-4 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${dragging ? 'border-cyan-300 bg-cyan-300/10' : 'border-white/20 bg-black/15 hover:border-cyan-300/40 hover:bg-white/5'}`}
      >
        {preview ? (
          <img
            src={preview}
            alt="Selected upload preview"
            className="max-h-36 rounded-lg object-contain"
          />
        ) : (
          <ImagePlus size={26} className="text-cyan-200/60" aria-hidden="true" />
        )}
        <span className="max-w-full truncate text-sm text-white/70">
          {value?.name || 'Drop an image or click to browse'}
        </span>
      </button>
      {value && (
        <button
          type="button"
          onClick={() => {
            setError('');
            onChange(null);
          }}
          className={`${chipClass} mt-2`}
        >
          Remove image
        </button>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-xs text-rose-200">
          {error}
        </p>
      )}
    </div>
  );
}
