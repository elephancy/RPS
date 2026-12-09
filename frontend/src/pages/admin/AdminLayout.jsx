import { lazy, Suspense, useCallback, useState } from 'react';
import { Navigate, NavLink, useLocation, useMatch } from 'react-router-dom';
import {
  Activity,
  Award,
  ClipboardList,
  Dice5,
  Heart,
  ListChecks,
  ScrollText,
  Shield,
  Store,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const GroupReacts = lazy(() => import('./AdminGroupReacts'));
const Health = lazy(() => import('./AdminHealth'));
const UsersSection = lazy(() => import('./AdminUsers'));
const Requests = lazy(() => import('./AdminRequests'));
const Bets = lazy(() => import('./AdminBets'));
const Content = lazy(() => import('./AdminContent'));
const Logs = lazy(() => import('./AdminLogs'));

const sections = [
  {
    id: 'group-reacts',
    label: 'Group Reacts',
    icon: Heart,
    Page: GroupReacts,
    badge: 'participants',
  },
  { id: 'health', label: 'Health', icon: Activity, Page: Health, adminOnly: true },
  {
    id: 'users',
    label: 'Users',
    icon: Users,
    Page: UsersSection,
    adminOnly: true,
    badge: 'accounts',
  },
  {
    id: 'requests',
    label: 'Requests',
    icon: ClipboardList,
    Page: Requests,
    badge: 'pending requests',
  },
  { id: 'bets', label: 'Bets', icon: Dice5, Page: Bets, badge: 'active bets' },
  { id: 'tasks', label: 'Tasks', icon: ListChecks, Page: Content, badge: 'tasks' },
  { id: 'achievements', label: 'Achievements', icon: Award, Page: Content, badge: 'achievements' },
  { id: 'store', label: 'Store', icon: Store, Page: Content, badge: 'store items' },
  { id: 'logs', label: 'Logs', icon: ScrollText, Page: Logs, adminOnly: true, badge: 'events' },
];

export default function AdminLayout({ section }) {
  const { user } = useAuth();
  const { search, hash } = useLocation();
  const isIndex = useMatch('/admin');
  const [counts, setCounts] = useState({});
  const active = sections.find((item) => item.id === section) ?? sections[0];
  const { Page, icon: SectionIcon } = active;
  const gameMaster = user?.role === 'game-master';
  const username = user?.username;
  const updateCount = useCallback(
    (count) => {
      if (!Number.isInteger(count) || count < 0) return;
      setCounts((previous) => {
        const accountCounts = previous[username] ?? {};
        if (accountCounts[active.id] === count) return previous;
        return { ...previous, [username]: { ...accountCounts, [active.id]: count } };
      });
    },
    [active.id, username]
  );

  if (isIndex || (gameMaster && active.adminOnly)) {
    return <Navigate to={{ pathname: '/admin/group-reacts', search, hash }} replace />;
  }

  return (
    <div className="grid min-w-0 items-start gap-5 pb-10 pt-3 text-slate-100 lg:grid-cols-[240px_1fr] lg:gap-7">
      <aside className="min-w-0 rounded-3xl border border-white/10 bg-slate-950/65 p-2 shadow-xl shadow-black/15 backdrop-blur-xl lg:sticky lg:top-24 lg:p-3">
        <div className="hidden items-center gap-3 border-b border-white/10 px-3 pb-4 pt-2 lg:flex">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200">
            <Shield size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-extrabold tracking-tight text-white">Admin workspace</p>
            <p className="truncate text-xs text-slate-400" title={username}>
              {username}
            </p>
          </div>
        </div>
        <nav
          aria-label="Admin workspace"
          className="flex gap-1.5 overflow-x-auto p-1 lg:mt-3 lg:flex-col lg:overflow-visible"
        >
          {sections
            .filter((item) => !gameMaster || !item.adminOnly)
            .map(({ id, label, icon: Icon, badge }) => {
              const selected = id === active.id;
              const count = counts[username]?.[id];
              return (
                <NavLink
                  key={id}
                  to={`/admin/${id}`}
                  end
                  aria-description={
                    badge && count != null ? `${count.toLocaleString()} ${badge}` : undefined
                  }
                  className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 ${selected ? 'border-cyan-300/25 bg-cyan-300/10 text-cyan-100' : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-white'}`}
                >
                  <Icon size={17} aria-hidden="true" className="shrink-0" />
                  {label}
                  {badge && count != null && (
                    <span
                      aria-hidden="true"
                      className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-xs tabular-nums text-slate-200"
                    >
                      {count.toLocaleString()}
                    </span>
                  )}
                </NavLink>
              );
            })}
        </nav>
      </aside>
      <div className="min-w-0 space-y-5">
        <header className="flex items-center gap-3 rounded-3xl border border-white/10 bg-linear-to-br from-cyan-950/55 to-slate-950/70 px-4 py-4 shadow-xl shadow-black/15 sm:gap-4 sm:px-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-cyan-300/20 bg-black/20 text-cyan-200">
            <SectionIcon size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-cyan-200/75 lg:hidden">Admin workspace</p>
            <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
              {active.label}
            </h1>
          </div>
        </header>
        <Suspense
          fallback={
            <p role="status" className="px-1 text-sm text-slate-400">
              Loading {active.label.toLowerCase()}…
            </p>
          }
        >
          <Page
            key={`${username}:${active.id}`}
            section={active.id}
            user={user}
            onBadgeChange={updateCount}
          />
        </Suspense>
      </div>
    </div>
  );
}
