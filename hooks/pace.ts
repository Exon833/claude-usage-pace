import type { SessionRateLimit } from 'claude-code'

const HOUR = 3_600_000
export const WINDOWS: Record<string, { label: string; title: string; ms: number }> = {
  five_hour: { label: '5h', title: 'Session', ms: 5 * HOUR },
  seven_day: { label: 'week', title: 'Weekly', ms: 7 * 24 * HOUR },
}

export type Pace = {
  label: string
  title: string
  used: number // % of the window's quota used
  elapsed: number // % of the window's time gone
  projected: number // % used at reset if the current rate holds
  limitInMs: number | null // when the limit is hit before reset, else null
  resetInMs: number
  ratePerMs: number // average fill rate so far this window, % per ms
}

export function pace(limit: SessionRateLimit, now: number): Pace | null {
  const w = WINDOWS[limit.kind]
  if (!w || !limit.resetsAt) return null
  const resetInMs = Math.max(0, Date.parse(limit.resetsAt) - now)
  const elapsedMs = Math.max(1, w.ms - resetInMs)
  const used = limit.percentUsed
  const projected = (used / elapsedMs) * w.ms
  const limitAtMs = used > 0 ? ((100 - used) / used) * elapsedMs : Infinity
  return {
    label: w.label,
    title: w.title,
    used,
    elapsed: (elapsedMs / w.ms) * 100,
    projected,
    limitInMs: limitAtMs < resetInMs ? limitAtMs : null,
    resetInMs,
    ratePerMs: used / elapsedMs,
  }
}

export const TIGHT = 85 // projected % at reset from which the reset lands "just in time"

export type State = 'over' | 'tight' | 'under'

// Bar cells, left to right: used, then a gap of free cells, then the tail.
// over:  tail is red, right after used, reaching to the projection (limit hit before reset).
// tight: no tail, the bar is orange only (projection lands at 85-100%).
// under: tail is green, from the bar's end back to the projection (quota that will go unused).
export function cells(p: Pace, width = 20) {
  const n = (pct: number) => Math.max(0, Math.min(width, Math.round((pct / 100) * width)))
  const used = n(p.used)
  const proj = Math.max(used, n(p.projected))
  const state: State = p.projected > 100 ? 'over' : p.projected >= TIGHT ? 'tight' : 'under'
  if (state === 'over') return { state, used, gap: 0, tail: proj - used, free: width - proj }
  if (state === 'tight') return { state, used, gap: width - used, tail: 0, free: 0 }
  return { state, used, gap: proj - used, tail: width - proj, free: 0 }
}

export function dur(ms: number) {
  const m = Math.round(ms / 60_000)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h}h ${m % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

const COLORS = { used: '#D97757', tight: '#E5A43B', over: '#E5484D', under: '#3FB27F', track: '#8888884D' }

// The limit as it would read at `now` had usage kept its average rate since `measuredAt`.
// The forecast at reset is unchanged by this; only the "used" point moves along it.
export function extrapolate(limit: SessionRateLimit, measuredAt: number, now: number): SessionRateLimit {
  const w = WINDOWS[limit.kind]
  if (!w || !limit.resetsAt || !measuredAt || now <= measuredAt) return limit
  const reset = Date.parse(limit.resetsAt)
  const before = w.ms - (reset - measuredAt)
  const after = w.ms - (reset - Math.min(now, reset))
  if (before <= 0) return limit
  return { ...limit, percentUsed: Math.min(100, (limit.percentUsed * after) / before) }
}

// Where the used fill stops drifting, and how long it takes to get there: 100% at the limit, else the forecast at reset.
export function driftEnd(p: Pace) {
  return { end: Math.min(100, p.projected), ms: p.limitInMs ?? p.resetInMs }
}

export const GLIDE_MS = 2000

// How a drawn bar's used fill moves: from `from`% at time `at`, growing `rate` %/ms up to `cap`%.
export type Drift = { from: number; rate: number; cap: number; at: number; proj: number }
export type Shown = { used: number; proj: number }
export function shownAt(d: Drift, now: number): Shown {
  return { used: Math.min(d.cap, d.from + d.rate * Math.max(0, now - d.at)), proj: d.proj }
}

export type Reading = { t: number; used: number }
const RECENT_MS = 15 * 60_000

// Readings kept for the recent rate: the last 15 minutes, started over when usage drops (a reset).
export function addReading(hist: readonly Reading[], r: Reading): Reading[] {
  const last = hist[hist.length - 1]
  if (last && r.used < last.used) return [r]
  return [...hist, r].filter(x => r.t - x.t <= RECENT_MS)
}

// Usage rate over the recent readings, % per ms; undefined with fewer than two or no growth.
export function recentRate(hist: readonly Reading[], now: number): number | undefined {
  const xs = hist.filter(x => now - x.t <= RECENT_MS)
  const a = xs[0], b = xs[xs.length - 1]
  if (!a || !b || a === b) return undefined
  return b.t > a.t && b.used > a.used ? (b.used - a.used) / (b.t - a.t) : undefined
}

// A thin rounded bar as SVG markup. Drawn 1000 units wide with preserveAspectRatio="none"
// so it stretches to the slot; rx is scaled by the slot's estimated pixel width to keep the ends round.
// Animated with SMIL: a 2s eased glide from what the last bar showed (`from`), then the used fill drifts
// on at `drift`'s rate (the window's average unless given). Static attributes hold the current values, for a surface that does not animate.
export function barSvg(p: Pace, slotPx: number, from?: Shown, drift?: { rate: number; cap: number }, heightPx = 6) {
  const pct = (v: number) => +(Math.max(0, Math.min(100, v)) * 10).toFixed(1)
  const rx = +((heightPx / 2) * (1000 / Math.max(100, slotPx))).toFixed(2)
  const glide = (attr: string, a: number, b: number) =>
    a === b ? '' : `<animate attributeName="${attr}" from="${a}" to="${b}" dur="${GLIDE_MS / 1000}s" calcMode="spline" keyTimes="0;1" keySplines="0.25 0.1 0.25 1" fill="freeze"/>`
  const rect = (x: number, w: number, fill: string, anim = '') =>
    `<rect x="${x}" y="0" width="${w}" height="${heightPx}" rx="${rx}" ry="${heightPx / 2}" fill="${fill}">${anim}</rect>`

  const c = cells(p, 100)
  const used = pct(p.used)
  const proj = Math.max(used, pct(p.projected))
  const fromUsed = from ? pct(from.used) : used
  const fromProj = from ? Math.max(fromUsed, pct(from.proj)) : proj
  const d = drift ?? { rate: p.ratePerMs, cap: driftEnd(p).end }
  const end = pct(d.cap)
  const ms = d.rate > 0 ? (Math.min(100, d.cap) - p.used) / d.rate : 0
  const grow = end > used && ms > 0
    ? `<animate attributeName="width" from="${used}" to="${end}" begin="${GLIDE_MS / 1000}s" dur="${Math.max(1, Math.round(ms / 1000))}s" fill="freeze"/>`
    : ''
  const fill = rect(0, used, c.state === 'tight' ? COLORS.tight : COLORS.used, glide('width', fromUsed, used) + grow)

  const body =
    rect(0, 1000, COLORS.track) +
    (c.state === 'over' ? rect(0, proj, COLORS.over, glide('width', fromProj, proj)) : '') +
    (c.state === 'under'
      ? rect(proj, 1000 - proj, COLORS.under, glide('x', fromProj, proj) + glide('width', 1000 - fromProj, 1000 - proj))
      : '') +
    fill
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${heightPx}" viewBox="0 0 1000 ${heightPx}" preserveAspectRatio="none">${body}</svg>`
}

// The note the agent gets when the weekly bar has no green part (usage at or past pace), else null.
export function weeklyPause(limits: readonly SessionRateLimit[], now: number): string | null {
  const limit = limits.find(l => l.kind === 'seven_day')
  const p = limit ? pace(limit, now) : null
  if (!p || cells(p).state === 'under') return null
  return [
    `Weekly Claude usage is at or ahead of its refill pace: ${Math.round(p.used)}% used with ${Math.round(p.elapsed)}% of the week gone,`,
    `on course for ${Math.round(p.projected)}% by the reset in ${dur(p.resetInMs)}.`,
    'Pause the work now: start no new tool calls or subtasks, leave anything half-done in a consistent state,',
    'and tell the user where you stopped and what is left. Continue only if the user tells you to.',
  ].join(' ')
}
