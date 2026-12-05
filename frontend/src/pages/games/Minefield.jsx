import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { API_BASE } from '../../api'
import toast from 'react-hot-toast'
import { RotateCcw, Save, Shield, Trash2 } from 'lucide-react'
import QuickBetBar from '../../components/QuickBetBar'
import RollingBalance from '../../components/RollingBalance'
import { MineBombIcon, MineGemIcon } from '../../components/SvgSymbols'
import { ActionButton, PageFrame, PageHero, StatCard } from '../../components/ui/page'
import soundEngine from '../../utils/soundEngine'

const LS_LAST = 'minefield.last'
const LS_PRESETS = 'minefield.presets'
const DEFAULT_BOARD = { rows: 5, cols: 5, mines: 5 }
const BOARD_SIZES = [3, 5, 7]
const MINE_COUNTS = [3, 5, 8, 12]

function readSaved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function writeSaved(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

export default function Minefield() {
  const { token, syncBalance, refreshUser, user } = useAuth()
  const [board, setBoard] = useState(() => readSaved(LS_LAST, DEFAULT_BOARD))
  const [presets, setPresets] = useState(() => readSaved(LS_PRESETS, []))
  const [presetName, setPresetName] = useState('')
  const [draftBet, setDraftBet] = useState('100')
  const [lastBet, setLastBet] = useState(null)
  const [round, setRound] = useState(null)
  const [pending, setPending] = useState(false)
  const [restoring, setRestoring] = useState(true)
  const [restoreError, setRestoreError] = useState('')
  const [reload, setReload] = useState(0)
  const [confirmForfeit, setConfirmForfeit] = useState(false)
  const pendingRef = useRef(false)

  const { rows, cols, mines } = board
  const totalCells = rows * cols
  const active = round?.status === 'active'
  const unavailable = restoring || Boolean(restoreError)
  const slidersDisabled = active || pending || unavailable
  const boardRows = round?.rows ?? rows
  const boardCols = round?.cols ?? cols
  const { safeCount = 0, currentMultiplier = 1, nextRaw = 0, nextMultiplier, nextPotentialReward } = round ?? {}

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    setRestoring(true)
    setRestoreError('')
    fetch(`${API_BASE}/api/games/minefield/active`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async res => {
      const data = await res.json()
      if (!res.ok) throw new Error(data.message || 'Could not load Minefield')
      if (controller.signal.aborted) return
      setConfirmForfeit(false)
      setRound(data.active ? { ...data, status: 'active', nextRaw: data.potentialReward } : null)
      if (data.active) {
        setBoard(current => current.rows === data.rows && current.cols === data.cols && current.mines === data.minesCount
          ? current
          : { rows: data.rows, cols: data.cols, mines: data.minesCount })
        setDraftBet(String(data.betAmount))
        setLastBet(data.betAmount)
      }
    }).catch(error => {
      if (!controller.signal.aborted) setRestoreError(error.message)
    }).finally(() => {
      if (!controller.signal.aborted) setRestoring(false)
    })
    return () => controller.abort()
  }, [token, reload])

  const request = useCallback(async (action, body) => {
    try {
      const res = await fetch(`${API_BASE}/api/games/minefield/${action}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      const json = await res.json()
      if (!res.ok) throw Object.assign(new Error(json?.message || 'Minefield action failed'), { status: res.status })
      syncBalance(json.balance, json.winStreak == null ? null : { winStreak: json.winStreak })
      return json
    } catch (error) {
      if (!error.status || error.status >= 500 || error.status === 409 || (action !== 'start' && (
        error.status === 404 || ['Round already ended', 'Cell already revealed'].includes(error.message)
      ))) {
        setRestoring(true)
        setReload(value => value + 1)
        void refreshUser({ silent: true })
      }
      throw error
    }
  }, [refreshUser, syncBalance, token])

  const runAction = useCallback(async (action) => {
    if (pendingRef.current || unavailable) return
    pendingRef.current = true
    setPending(true)
    try {
      await action()
    } catch (err) {
      toast.error(err.message)
    } finally {
      pendingRef.current = false
      setPending(false)
    }
  }, [unavailable])

  const startGame = useCallback(() => runAction(async () => {
    const betAmount = Number(draftBet)
    if (!Number.isInteger(betAmount) || betAmount < 1 || betAmount > 100000) {
      throw new Error('Enter a whole-coin stake from 1 to 100,000.')
    }
    const json = await request('start', { betAmount, rows, cols, mines })
    setConfirmForfeit(false)
    setLastBet(betAmount)
    setRound({
      ...json,
      rows,
      cols,
      status: 'active',
      revealedCells: [],
      shieldedMines: [],
      safeCount: 0,
      nextRaw: betAmount,
    })
  }), [cols, draftBet, mines, request, rows, runAction])

  const settleRound = useCallback(async (sessionId, multiplier, cleared) => {
    const json = await request('cashout', { sessionId })
    setConfirmForfeit(false)
    setRound(current => ({ ...current, status: 'cashedOut', reward: json.reward, mines: json.mines ?? [] }))
    soundEngine.win(multiplier >= 2.5)
    toast.success(`${cleared ? 'Field cleared!' : 'Cashed out!'} +${json.reward.toLocaleString()} coins`)
  }, [request])

  const cashOut = useCallback(() => {
    if (!active || safeCount === 0) return
    return runAction(() => settleRound(round.sessionId, currentMultiplier, false))
  }, [active, currentMultiplier, round?.sessionId, runAction, safeCount, settleRound])

  const canStart = !active || round.revealedCells.length === 0

  useEffect(() => {
    const onKey = (event) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest?.('input, textarea, select, [contenteditable]')) return
      const key = event.key.toLowerCase()
      if (key === 'c' && active && safeCount > 0) cashOut()
      if (key === 'r' && round && canStart) startGame()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, canStart, cashOut, round, safeCount, startGame])

  const revealCell = (id) => {
    if (!active || round.revealedCells.includes(id)) return
    return runAction(async () => {
      const json = await request('reveal', { sessionId: round.sessionId, cellIndex: id })
      if (json.exploded) {
        setConfirmForfeit(false)
        setRound(current => ({ ...current, status: 'exploded', explodedCell: id, mines: json.mines }))
        soundEngine.explode()
        return
      }
      setRound(current => ({
        ...current,
        revealedCells: [...current.revealedCells, id],
        safeCount: json.safeCount,
        shieldedMines: json.shieldedMines,
        extraSafeClicks: json.extraSafeClicks ?? current.extraSafeClicks,
        currentMultiplier: json.currentMultiplier,
        nextRaw: json.potentialReward,
        nextMultiplier: json.nextMultiplier,
        nextPotentialReward: json.nextPotentialReward,
      }))
      if (json.shieldedMines.includes(id)) soundEngine.chip()
      else soundEngine.gemStep(json.safeCount)
      if (json.cleared) {
        await settleRound(round.sessionId, json.currentMultiplier, true)
      }
    })
  }

  const selectSize = (size) => {
    setBoard({ rows: size, cols: size, mines: Math.min(mines, size * size - 1) })
  }

  const selectMines = (count) => setBoard({ rows, cols, mines: count })

  const applyPreset = (preset) => {
    setBoard(preset)
    writeSaved(LS_LAST, preset)
  }

  const savePreset = () => {
    const name = presetName.trim()
    if (!name) return toast.error('Name your preset')
    const preset = { name, rows, cols, mines }
    const next = [...presets.filter(item => item.name !== name), preset]
    writeSaved(LS_PRESETS, next)
    setPresets(next)
    applyPreset(preset)
    setPresetName('')
    toast.success('Preset saved')
  }

  const deletePreset = (name) => {
    const next = presets.filter(item => item.name !== name)
    writeSaved(LS_PRESETS, next)
    setPresets(next)
    if (board.name === name) {
      const custom = { rows, cols, mines }
      setBoard(custom)
      writeSaved(LS_LAST, custom)
    }
    toast.success('Preset deleted')
  }

  return (
    <PageFrame className="bg-[radial-gradient(circle_at_18%_5%,rgba(244,63,94,0.14),transparent_32%),radial-gradient(circle_at_88%_2%,rgba(16,185,129,0.11),transparent_32%),linear-gradient(180deg,#04070f_0%,#09090b_55%,#020202_100%)]">
      <style>{`
        @keyframes minefield-gem-flip {
          from { opacity: 0; transform: perspective(160px) rotateY(-80deg) scale(0.75); }
          70% { opacity: 1; transform: perspective(160px) rotateY(8deg) scale(1.12); }
          to { opacity: 1; transform: perspective(160px) rotateY(0) scale(1); }
        }
      `}</style>
      <PageHero
        title="Minefield"
        description="Reveal safe tiles to raise your payout, then cash out before you hit a mine."
        actions={<StatCard label="Balance" value={<RollingBalance value={user?.balance} />} tone="text-emerald-100" />}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <section aria-label="Round setup" className="space-y-5 rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-5">
          <fieldset disabled={slidersDisabled}>
            <legend className="mb-2 text-sm font-semibold">Square board</legend>
            <div className="grid grid-cols-3 gap-2">
              {BOARD_SIZES.map(size => (
                <ActionButton
                  key={size}
                  aria-pressed={rows === size && cols === size}
                  onClick={() => selectSize(size)}
                  variant={rows === size && cols === size ? 'emerald' : 'default'}
                  className="px-2"
                >
                  {size}×{size}
                </ActionButton>
              ))}
            </div>
            {rows !== cols || !BOARD_SIZES.includes(rows) ? (
              <p className="mt-2 text-xs text-white/65">Custom board · {rows}×{cols}</p>
            ) : null}
          </fieldset>

          <fieldset disabled={slidersDisabled}>
            <legend className="mb-2 text-sm font-semibold">Mines · {mines} / {totalCells}</legend>
            <div className="grid grid-cols-4 gap-2">
              {MINE_COUNTS.map(count => (
                <ActionButton
                  key={count}
                  disabled={count >= totalCells}
                  aria-pressed={mines === count}
                  onClick={() => selectMines(count)}
                  variant={mines === count ? 'rose' : 'default'}
                  className="px-2"
                >
                  {count}
                </ActionButton>
              ))}
            </div>
            <input
              aria-label="Mine count"
              type="range"
              min={2}
              max={totalCells - 1}
              value={mines}
              onChange={event => selectMines(Number(event.target.value))}
              className="mt-3 h-6 w-full accent-rose-400"
            />
          </fieldset>

          <details className="rounded-2xl border border-white/10 bg-black/20 p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              Saved presets{board.name ? ` · ${board.name}` : ''}
            </summary>
            <fieldset disabled={slidersDisabled} className="mt-3 space-y-3">
              <div className="flex gap-2">
                <input
                  aria-label="Preset name"
                  placeholder="Preset name"
                  value={presetName}
                  onChange={event => setPresetName(event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-white"
                />
                <ActionButton onClick={savePreset} aria-label="Save preset" className="px-3">
                  <Save size={16} />
                </ActionButton>
              </div>
              {presets.map(preset => (
                <div key={preset.name} className="flex items-center justify-between gap-2 text-sm">
                  <button type="button" onClick={() => applyPreset(preset)} className="min-w-0 text-left break-words hover:text-emerald-200">
                    {preset.name} <span className="text-white/55">({preset.rows}×{preset.cols}, {preset.mines} mines)</span>
                  </button>
                  <button type="button" onClick={() => deletePreset(preset.name)} aria-label={`Delete ${preset.name}`} className="shrink-0 p-2 text-white/65 hover:text-rose-200">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </fieldset>
          </details>

          <QuickBetBar value={String(draftBet)} onChange={setDraftBet} balance={user?.balance} disabled={slidersDisabled} lastBet={lastBet} min={1} label="Stake" />
          {canStart && (
            <ActionButton onClick={startGame} disabled={pending || unavailable} variant="cyan" className="w-full" title={round ? 'Start round (R)' : undefined}>
              {active ? 'Restart' : round ? 'Play again' : 'Enter field'}
            </ActionButton>
          )}
          {active && !canStart && (
            confirmForfeit ? (
              <div className="space-y-2">
                <p className="text-sm text-rose-100">Restarting forfeits this round’s stake.</p>
                <div className="flex flex-wrap gap-2">
                  <ActionButton onClick={startGame} variant="rose" disabled={pending}>Forfeit and restart</ActionButton>
                  <ActionButton onClick={() => setConfirmForfeit(false)} disabled={pending}>Cancel</ActionButton>
                </div>
              </div>
            ) : <ActionButton onClick={() => setConfirmForfeit(true)} disabled={pending}>Restart round</ActionButton>
          )}
        </section>

        <section className="min-w-0 rounded-3xl border border-white/10 bg-slate-950/75 p-3 sm:p-5" aria-label="Minefield board">
          {restoring ? <p role="status">Checking for an active round…</p> : restoreError ? (
            <div className="mb-4 flex items-center justify-between gap-3 text-rose-200">
              <p role="alert">{restoreError}</p>
              <ActionButton aria-label="Retry loading Minefield" title="Retry" onClick={() => setReload(value => value + 1)}>
                <RotateCcw size={16} />
              </ActionButton>
            </div>
          ) : active ? (
            <section aria-label="Multiplier ladder" className="mb-4 grid grid-cols-2 items-stretch gap-2 sm:grid-cols-[auto_1fr_1fr]">
              <h2 className="col-span-full text-sm font-bold text-white/85">Multiplier Ladder</h2>
              <div className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 sm:col-span-1 sm:flex-col sm:justify-center">
                <span className="text-xs text-white/65">Safe tiles</span>
                <strong className="tabular-nums">{safeCount}</strong>
              </div>
              <button
                type="button"
                onClick={cashOut}
                disabled={pending || safeCount === 0}
                aria-keyshortcuts="C"
                className="rounded-xl border border-emerald-300/60 bg-emerald-400/20 px-2 py-2 text-emerald-50 shadow-[0_0_20px_#10b98140] enabled:hover:bg-emerald-400/35 disabled:opacity-60"
              >
                <span className="block text-xs font-black tracking-wide">CASH OUT <kbd className="ml-1 rounded border border-emerald-200/30 px-1 text-[10px]">C</kbd></span>
                <span className="block text-sm font-bold tabular-nums">{currentMultiplier.toFixed(2)}x · {nextRaw.toLocaleString()} coins</span>
              </button>
              <div className="flex flex-col justify-center rounded-xl border border-cyan-300/20 bg-cyan-300/5 px-2 py-2 text-center">
                <span className="text-xs text-cyan-100/70">Next tile</span>
                <strong className="text-sm tabular-nums text-cyan-100">
                  {nextMultiplier == null ? 'Field cleared' : `${nextMultiplier.toFixed(2)}x · ${nextPotentialReward.toLocaleString()} coins`}
                </strong>
              </div>
            </section>
          ) : (
            <p role="status" className="mb-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
              {round?.status === 'exploded' ? 'Mine hit. Round lost.'
                : round?.status === 'cashedOut' ? `Cashed out ${round.reward.toLocaleString()} coins.`
                  : 'Set a stake and enter the field.'}
            </p>
          )}

          <div
            className={`mx-auto grid max-w-xl gap-1.5 sm:gap-2 ${round?.status === 'exploded' ? 'animate-impact-shake' : ''}`}
            style={{ gridTemplateColumns: `repeat(${boardCols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: boardRows * boardCols }, (_, id) => {
              const revealed = round?.revealedCells.includes(id)
              const shielded = round?.shieldedMines?.includes(id)
              const safe = revealed && !shielded
              const mine = !shielded && round?.mines?.includes(id)
              const hit = round?.explodedCell === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => revealCell(id)}
                  disabled={!active || pending || unavailable || revealed}
                  aria-label={`Tile ${Math.floor(id / boardCols) + 1}, ${(id % boardCols) + 1}${shielded ? ', shielded mine' : mine ? ', mine' : safe ? ', safe' : ''}`}
                  className={`flex aspect-square items-center justify-center rounded-md border motion-safe:transition-transform sm:rounded-xl ${
                    mine ? `border-rose-400/50 bg-rose-950 ${hit ? 'ring-2 ring-rose-300' : ''} ${round.status === 'cashedOut' ? 'opacity-45' : ''}`
                      : shielded ? 'border-cyan-300/60 bg-cyan-950 text-cyan-200 shadow-[0_0_12px_#22d3ee55]'
                      : safe ? 'border-emerald-300/50 bg-emerald-900/60 ring-1 ring-emerald-400/65 shadow-[0_0_12px_#10b98145]'
                        : 'border-slate-600/70 bg-linear-to-br from-slate-700 to-slate-900 shadow-[inset_0_-3px_0_#020617] enabled:hover:border-cyan-200/70 motion-safe:enabled:active:scale-95'
                  }`}
                >
                  {shielded ? <Shield className="size-3/5 max-w-10" /> : mine ? <MineBombIcon className="size-3/5 max-w-10" /> : safe ? (
                    <MineGemIcon className="size-3/5 max-w-10 motion-safe:animate-[minefield-gem-flip_220ms_ease-out_both]" />
                  ) : null}
                </button>
              )
            })}
          </div>
          {active && (round.extraSafeClicks > 0 || round.mineReduction > 0) && (
            <div className="mt-4 flex flex-wrap gap-3 text-xs text-emerald-200">
              {round.extraSafeClicks > 0 && <span>Protected clicks · {round.extraSafeClicks}</span>}
              {round.mineReduction > 0 && <span>Mine reduction · {round.mineReduction}</span>}
            </div>
          )}
        </section>
      </div>
    </PageFrame>
  )
}
