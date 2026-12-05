import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { API_BASE } from '../api';

const AuthContext = createContext();

function readSession() {
  let token;
  let user = null;
  try {
    token = localStorage.getItem('token');
    user = JSON.parse(localStorage.getItem('user'));
  } catch {
    // A refresh can restore a missing or unreadable cache.
  }
  return token ? { session: { token }, user } : { session: null, user: null };
}

function balanceUpdate(balance) {
  const amount = Number(balance);
  return balance != null && Number.isFinite(amount)
    ? { balance: Math.round(amount * 100) / 100 }
    : {};
}

async function readAccount(token, path, method = 'GET') {
  const response = await fetch(API_BASE + '/api/user/' + path, {
    method,
    headers: { Authorization: 'Bearer ' + token },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.message || data?.error || 'Could not load your account.'), { status: response.status });
  }
  return data;
}

export function AuthProvider({ children }) {
  const [account, setAccount] = useState(readSession);
  const current = useRef(account);
  const revision = useRef(0);
  const balanceMutations = useRef(0);
  const { session, user } = account;
  const token = session?.token ?? null;
  const [checkingSession, setCheckingSession] = useState(Boolean(token && !user));

  const commit = useCallback((next) => {
    const sessionChanged = current.current.session !== next.session;
    current.current = next;
    setAccount(next);
    try {
      if (sessionChanged) {
        if (next.session) localStorage.setItem('token', next.session.token);
        else localStorage.removeItem('token');
      }
      if (next.user) localStorage.setItem('user', JSON.stringify(next.user));
      else localStorage.removeItem('user');
    } catch {
      // The active account remains available if storage fails.
    }
  }, []);

  const login = useCallback(({ token, user }) => {
    revision.current += 1;
    commit({ session: { token }, user: { ...user, ...balanceUpdate(user?.balance) } });
  }, [commit]);

  const logout = useCallback(() => {
    revision.current += 1;
    commit({ session: null, user: null });
  }, [commit]);

  const syncBalance = useCallback((nextBalance, extra = null) => {
    const active = current.current;
    if (!session || active.session !== session || !active.user) return;
    const fields = { ...extra, ...balanceUpdate(nextBalance) };
    if (!Object.keys(fields).length) return;
    revision.current += 1;
    if (Object.hasOwn(fields, 'balance')) balanceMutations.current += 1;
    commit({ session, user: { ...active.user, ...fields } });
  }, [session, commit]);

  const refreshUser = useCallback(async ({ silent = false } = {}) => {
    if (!session || current.current.session !== session) return;
    const request = ++revision.current;
    const isCurrent = () => request === revision.current && current.current.session === session;
    try {
      let data;
      try {
        data = await readAccount(session.token, 'stats');
      } catch (error) {
        if (!silent || !isCurrent() || [401, 403].includes(error.status)) throw error;
        data = await readAccount(session.token, 'me');
      }
      if (!isCurrent()) return;
      commit({ session, user: { ...current.current.user, ...data, ...balanceUpdate(data.balance) } });
      return data;
    } catch (error) {
      if (!isCurrent()) return;
      if ([401, 403].includes(error.status)) logout();
      if (!silent) toast.error(error.message);
    }
  }, [session, commit, logout]);

  const markOnboardingCompleted = useCallback(async () => {
    if (!session || current.current.session !== session) return false;
    const startedAt = balanceMutations.current;
    const data = await readAccount(session.token, 'onboarding/complete', 'POST');
    if (current.current.session !== session) return false;
    if (data.onboardingCompleted !== true) throw new Error('Could not complete onboarding.');
    syncBalance(startedAt === balanceMutations.current ? data.balance : null, { onboardingCompleted: true });
    return true;
  }, [session, syncBalance]);

  useEffect(() => {
    let active = true;
    refreshUser({ silent: true }).finally(() => {
      if (active) setCheckingSession(false);
    });
    return () => { active = false; };
  }, [refreshUser]);

  return (
    <AuthContext.Provider value={{ token, user, loading: checkingSession && !user, login, logout, refreshUser, syncBalance, markOnboardingCompleted }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
