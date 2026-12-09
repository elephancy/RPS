import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen, Coins, Dice5, Flame, Gamepad2, Landmark, LayoutDashboard, LifeBuoy,
  LogOut, Menu, Play, Shield, Store, TrendingUp, Trophy, User, Volume2, VolumeX, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import SkipLink from './SkipLink';
import RollingBalance from './RollingBalance';
import { API_BASE } from '../api';
import { useAuth } from '../context/AuthContext';
import soundEngine, { isSoundMuted, subscribeSoundMute, toggleSoundMuted } from '../utils/soundEngine';

const playerLinks = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Arcade', to: '/games', icon: Gamepad2 },
  { label: 'Market', to: '/market', icon: TrendingUp },
  { label: 'Bets', to: '/bets', icon: Dice5 },
  { label: 'Economy', to: '/economy', icon: Landmark },
  { label: 'Store', to: '/store', icon: Store },
  { label: 'Leaderboard', to: '/leaderboard', icon: Trophy },
  { label: 'Profile', to: '/profile', icon: User },
];
const staffLink = { label: 'Admin', to: '/admin', icon: Shield };
const guestLinks = [
  { label: 'Reactions', to: '/reactions', icon: Trophy },
  { label: 'Rules', to: '/rules', icon: BookOpen },
  { label: 'Login', to: '/login', icon: User },
];
const mobilePaths = ['/dashboard', '/market', '/games', '/bets'];
const bailoutRequests = new Set();

export function HudBalance({ value = 0, suffix = '', compact }) {
  const amount = Number(value) || 0;
  if (amount >= 0 && Number.isInteger(amount)) {
    return <RollingBalance value={amount} suffix={suffix} compact={compact} />;
  }
  return (
    <span className="inline-flex items-baseline gap-1 tabular-nums">
      <span className="font-extrabold tracking-tight">{amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
      {suffix && <span className="text-[11px] font-semibold opacity-70">{suffix}</span>}
    </span>
  );
}

export function BailoutButton({ eligible, onClaim }) {
  const { token, user, syncBalance } = useAuth();
  const [claiming, setClaiming] = useState(false);

  async function claim() {
    if (!token || bailoutRequests.has(token)) return;
    bailoutRequests.add(token);
    setClaiming(true);
    try {
      const res = await fetch(API_BASE + '/api/user/bailout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.balance == null) throw new Error(data?.message || 'Bailout is unavailable.');
      if (localStorage.getItem('token') !== token) return;
      syncBalance(data.balance, { nextBailoutAt: data.nextBailoutAt });
      onClaim?.(data);
      toast.success('Bailout credited ' + (data.credited ?? 250) + ' coins');
      try {
        soundEngine.win();
      } catch {
        // Audio availability does not affect a successful claim.
      }
    } catch (error) {
      toast.error(error.message || 'Bailout is unavailable.');
    } finally {
      bailoutRequests.delete(token);
      setClaiming(false);
    }
  }

  if (!eligible || !token || Date.parse(user?.nextBailoutAt) > Date.now()) return null;
  return (
    <button
      type="button"
      onClick={claim}
      disabled={claiming}
      aria-label={claiming ? 'Claiming Bailout' : 'Claim Bailout, 250 coins'}
      title="Bailout · 250 coins"
      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300/35 bg-emerald-400/15 p-2 text-xs font-bold text-emerald-100 transition-colors hover:bg-emerald-400/25 disabled:opacity-60"
    >
      <LifeBuoy size={16} className={claiming ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
      <span className="hidden sm:inline">+250</span>
    </button>
  );
}

function SpinnerDot() {
  return (
    <span className="relative flex h-1.5 w-1.5 shrink-0" role="img" aria-label="Spinners ready">
      <span className="absolute inset-0 rounded-full bg-emerald-300 opacity-75 motion-safe:animate-ping" />
      <span className="relative h-full w-full rounded-full bg-emerald-300" />
    </span>
  );
}

export default function Navbar() {
  const { token, user, logout } = useAuth();
  const isLoggedIn = Boolean(token && user);
  const isStaff = ['admin', 'global-admin', 'game-master'].includes(user?.role);
  const items = isLoggedIn ? (isStaff ? [...playerLinks, staffLink] : playerLinks) : guestLinks;
  const dockItems = isLoggedIn ? mobilePaths.map(path => playerLinks.find(item => item.to === path)) : guestLinks;
  const muted = useSyncExternalStore(subscribeSoundMute, isSoundMuted);
  const [badges, setBadges] = useState(null);
  const [open, setOpen] = useState(false);
  const drawerRef = useRef(null);
  const triggerRef = useRef(null);
  const location = useLocation();
  const route = location.pathname + location.search;
  const lowBalance = isLoggedIn && user.balance < 50;
  const streak = user?.winStreak ?? 0;

  useEffect(() => setOpen(false), [route]);

  useEffect(() => {
    setBadges(null);
    if (!token || !isLoggedIn) return;

    const controller = new AbortController();
    fetch(API_BASE + '/api/user/feed', {
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal,
    })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!controller.signal.aborted) setBadges(data?.badges ?? null);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [token, isLoggedIn, route, lowBalance]);

  useEffect(() => {
    if (!open) return;
    const drawer = drawerRef.current;
    drawer.querySelector('a')?.focus();

    function onKey(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'Tab') {
        const links = Array.from(drawer.querySelectorAll('a, button'));
        const first = links[0];
        const last = links.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  function openMenu(event) {
    triggerRef.current = event.currentTarget;
    setOpen(true);
  }

  function closeMenu() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  const showSpinnerDot = item => item.to === '/games' && badges?.readySpinners > 0;
  const muteLabel = muted ? 'Enable sound' : 'Mute sound';

  return (
    <>
      <nav aria-label="Main navigation" className="fixed inset-x-0 top-0 z-50 px-2 pt-[env(safe-area-inset-top)] sm:px-4">
        <SkipLink />
        <div className="glass-shell mx-auto flex max-w-7xl items-center gap-1.5 rounded-2xl px-1.5 py-2 sm:px-3">
          <Link to="/" className="group flex shrink-0 items-center gap-2 rounded-2xl p-1.5 transition-colors hover:bg-white/10" aria-label="Home">
            <img src="/assets/brand/logo.ico" alt="" className="h-8 w-8 rounded-xl object-cover ring-1 ring-white/10" />
            <span className="hidden text-sm font-extrabold tracking-[0.18em] text-white/95 sm:max-lg:inline xl:inline">RPS</span>
          </Link>

          <div className="hidden flex-1 items-center justify-center gap-1 lg:flex">
            {items.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={item.to === '/games' ? 'Play arcade' : item.label}
                title={item.label}
                className={({ isActive }) =>
                  'relative inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-xs font-bold transition-colors ' +
                  (item.to === '/games'
                    ? 'border-amber-200/50 bg-amber-300 text-amber-950 hover:bg-amber-200'
                    : isActive ? 'border-white/20 bg-white/15 text-white' : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white')
                }
              >
                <item.icon size={16} aria-hidden="true" />
                {item.to === '/games' && 'Play'}
                {!isLoggedIn && <span>{item.label}</span>}
                {showSpinnerDot(item) && <span className="absolute -right-0.5 -top-0.5"><SpinnerDot /></span>}
              </NavLink>
            ))}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            {isLoggedIn && (
              <>
                <BailoutButton
                  eligible={Boolean(badges?.canBailout && lowBalance)}
                  onClaim={() => setBadges(previous => ({ ...previous, canBailout: false }))}
                />
                <Link
                  to="/dashboard"
                  aria-label={(user?.balance || 0).toLocaleString() + ' coins, open dashboard'}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-amber-300/35 bg-amber-400/10 px-1.5 text-xs text-amber-100 transition-colors hover:bg-amber-400/20 sm:px-2.5"
                >
                  <Coins size={14} aria-hidden="true" />
                  <HudBalance value={user?.balance} compact />
                </Link>
                {streak > 0 && (
                  <span role="img" aria-label={streak + ' game win streak'} title={streak + ' game win streak'} className="inline-flex min-h-9 items-center gap-0.5 rounded-lg border border-orange-300/30 bg-orange-500/15 px-1.5 text-xs font-black tabular-nums text-orange-200">
                    <Flame size={15} fill="currentColor" aria-hidden="true" />{streak.toLocaleString()}
                  </span>
                )}
              </>
            )}
            <button type="button" onClick={toggleSoundMuted} aria-label={muteLabel} title={muteLabel} className="rounded-lg border border-white/10 p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white">
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            {isLoggedIn && (
              <button type="button" onClick={logout} aria-label="Log out" title="Log out" className="hidden rounded-full border border-red-400/20 bg-red-500/10 p-2 text-red-100 transition-colors hover:bg-red-500/20 lg:inline-flex">
                <LogOut size={15} />
              </button>
            )}
            <button type="button" onClick={openMenu} aria-label="Open menu" aria-expanded={open} aria-controls={open ? 'mobile-drawer' : undefined} className="rounded-full border border-white/10 p-2 text-white/90 lg:hidden">
              <Menu size={17} />
            </button>
          </div>
        </div>
      </nav>

      <nav aria-label="Mobile shortcuts" className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 lg:hidden">
        <div className="glass-shell grid gap-1 rounded-2xl p-1.5" style={{ gridTemplateColumns: 'repeat(' + (dockItems.length + 1) + ', minmax(0, 1fr))' }}>
          {dockItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                'flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-[10px] font-bold transition-colors ' +
                (item.to === '/games'
                  ? '-mt-3 border border-amber-100/55 bg-amber-300 text-amber-950 shadow-[0_3px_0_#9a6b17] hover:bg-amber-200'
                  : isActive ? 'bg-white/10 text-white' : 'text-white/70 hover:text-white')
              }
            >
              <span className="relative">
                {item.to === '/games' ? <Play size={20} fill="currentColor" aria-hidden="true" /> : <item.icon size={17} aria-hidden="true" />}
                {showSpinnerDot(item) && <span className="absolute -right-2 top-0"><SpinnerDot /></span>}
              </span>
              {item.to === '/games' ? 'Play' : item.label}
            </NavLink>
          ))}
          <button type="button" onClick={openMenu} aria-expanded={open} aria-controls={open ? 'mobile-drawer' : undefined} className="flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[10px] font-semibold text-white/65 transition-colors hover:text-white">
            <Menu size={17} />
            More
          </button>
        </div>
      </nav>

      {open && (
        <div className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-black/65 px-3 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden" onClick={event => {
          if (event.target === event.currentTarget) closeMenu();
        }}>
          <div id="mobile-drawer" ref={drawerRef} className="glass-shell rounded-[28px] p-3" role="dialog" aria-modal="true" aria-labelledby="mobile-menu-title">
            <div className="mb-2 flex items-center justify-between px-2">
              <h2 id="mobile-menu-title" className="text-sm font-bold text-white">Navigation</h2>
              <button type="button" onClick={closeMenu} aria-label="Close menu" className="rounded-full border border-white/10 p-2 text-white/80">
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {items.map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    'flex items-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-3 text-sm font-medium transition-colors ' +
                    (isActive ? 'bg-white/10 text-white' : 'text-white/75 hover:bg-white/5')
                  }
                >
                  <item.icon size={16} aria-hidden="true" />
                  {item.label}
                  {showSpinnerDot(item) && <SpinnerDot />}
                </NavLink>
              ))}
            </div>
            {isLoggedIn && (
              <button type="button" onClick={() => { logout(); setOpen(false); }} className="mt-2 flex items-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">
                <LogOut size={15} />
                Log out
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
