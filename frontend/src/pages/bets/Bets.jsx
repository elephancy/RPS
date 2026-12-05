import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChartNoAxesColumnIncreasing, ClipboardList, Clock, Crown, Dice5, Layers3 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../api';
import QuickBetBar from '../../components/QuickBetBar';
import { EmptyState, PageFrame } from '../../components/ui/page';
import soundEngine from '../../utils/soundEngine';

const isDailyGroupMarket = ({ title, description }) =>
  /\[auto-daily \d{4}-\d{2}-\d{2}\]|^top group reactions\b/i.test(title || '') ||
  /\[auto-daily \d{4}-\d{2}-\d{2}\]/i.test(description || '');

export default function Bets() {
  const [bets, setBets] = useState([]);
  const [amount, setAmount] = useState({});
  const [placing, setPlacing] = useState(false);
  const placingRef = useRef(false);
  const [loadStatus, setLoadStatus] = useState('loading');
  const { token, user, refreshUser, syncBalance } = useAuth();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoadStatus('loading');
    axios.get(`${API_BASE}/api/bets/active`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(response => {
        if (controller.signal.aborted) return;
        setBets(response.data);
        setLoadStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadStatus('error');
      });
    return () => controller.abort();
  }, [token]);

  const daily = bets.filter(isDailyGroupMarket);
  const other = bets.filter(bet => !isDailyGroupMarket(bet));

  const handlePlaceBet = async (betId, optionText) => {
    if (placingRef.current) return;
    const wager = Number(amount[betId] || 0);
    if (!Number.isFinite(wager) || wager <= 0) return toast.error('Enter a valid wager');
    if (user?.balance != null && wager > user.balance) return toast.error('Insufficient balance');

    placingRef.current = true;
    setPlacing(true);
    try {
      const { data } = await axios.post(
        `${API_BASE}/api/bets/predict`,
        { betId, choice: optionText, amount: wager },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.balance != null) syncBalance(data.balance);
      if (data.bet) setBets(prev => prev.map(bet => bet._id === betId ? data.bet : bet));
      soundEngine.chip();
      toast.success('Bet placed');
      setAmount(prev => ({ ...prev, [betId]: '' }));
      if (data.balance == null) await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Bet placement failed');
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  };

  return (
    <PageFrame className="pt-0! bg-[radial-gradient(ellipse_at_top_left,#233b2f_0%,#111d18_42%,#0a1110_85%)]">
      <div className="space-y-4 py-5 sm:py-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-3 text-4xl font-black tracking-tight">
            <Dice5 className="text-amber-200" aria-hidden="true" /> Bet Board
          </h1>
          <div className="flex flex-wrap gap-2">
            <Link to="/bets/parlay" className="btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm"><Layers3 size={16} aria-hidden="true" /> Build parlay</Link>
            <Link to="/requests/bets" className="btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm"><ClipboardList size={16} aria-hidden="true" /> Request market</Link>
          </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/25 bg-amber-400/10 p-4">
          <div>
            <h2 className="flex items-center gap-2 font-black text-amber-100"><Crown size={19} aria-hidden="true" /> Daily Group Markets</h2>
            <p className="mt-1 text-sm text-white/75">{daily.length ? 'Pick who will finish first in today’s reactions.' : loadStatus === 'ready' ? 'No daily group market is open right now.' : 'Follow the race for today’s Reaction Crown.'}</p>
          </div>
          <Link to="/leaderboard?tab=reactions" className="inline-flex items-center gap-1 text-sm font-bold text-amber-100 hover:underline">
            Reaction Crown <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>

        {loadStatus === 'loading' ? (
          <p role="status" className="py-3 text-sm text-white/75">Loading markets…</p>
        ) : loadStatus === 'error' ? (
          <EmptyState title="Markets unavailable" description="Check back shortly." />
        ) : !bets.length ? (
          <EmptyState title="No open markets" description="Check back later or request a new market." />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {[...daily, ...other].map((bet) => {
              const dailyGroupMarket = isDailyGroupMarket(bet);
              const disabled = placing || Date.now() >= new Date(bet.endTime).getTime();
              return (
                <motion.article
                  key={bet._id}
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`min-w-0 rounded-xl border bg-[#141918] p-4 sm:p-5 ${dailyGroupMarket ? 'border-amber-300/40' : 'border-white/10'}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 wrap-anywhere">
                      {dailyGroupMarket && (
                        <span className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-amber-300/10 px-2 py-1 text-xs font-bold text-amber-100">
                          <Crown size={13} aria-hidden="true" />
                          Daily Group Market
                        </span>
                      )}
                      <h2 className="text-2xl font-black">{bet.title}</h2>
                      {bet.description && <p className="mt-2 text-sm leading-6 text-white/60">{bet.description}</p>}
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-black/25 p-3 text-cyan-200">
                      <ChartNoAxesColumnIncreasing size={20} />
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2 text-xs text-white/45">
                    <Clock size={14} />
                    <span>Ends {new Date(bet.endTime).toLocaleString()}</span>
                  </div>

                  <div className="mt-5">
                    <QuickBetBar
                      compact
                      min={1}
                      value={amount[bet._id] || ''}
                      onChange={value => setAmount(prev => ({ ...prev, [bet._id]: value }))}
                      balance={user?.balance}
                      disabled={disabled}
                    />
                  </div>

                  <div className="mt-4 grid gap-3">
                    {bet.options.map((opt) => (
                      <button
                        key={opt.text}
                        onClick={() => handlePlaceBet(bet._id, opt.text)}
                        disabled={disabled}
                        className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-left transition hover:border-cyan-200/30 hover:bg-cyan-300/10 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span className="font-semibold">{opt.text}</span>
                        <span className="rounded-full bg-white/10 px-3 py-1 text-sm text-cyan-100">{opt.odds}x</span>
                        <span className="text-xs text-white/45">{opt.votes?.length || 0} picks</span>
                      </button>
                    ))}
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>
    </PageFrame>
  );
}
