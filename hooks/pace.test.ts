import { expect, test } from 'claude-code/testing'
import { addReading, barSvg, cells, extrapolate, pace, recentRate, shownAt } from './pace'

const now = Date.parse('2026-11-27T12:00:00Z')
const at = (h: number) => new Date(now + h * 3_600_000).toISOString()

test('over: red tail right after used, limit time given', () => {
  // 1h into 5h (20% gone), 50% used -> projected 250%, limit in 1h
  const p = pace({ kind: 'five_hour', percentUsed: 50, resetsAt: at(4) }, now)!
  expect(Math.round(p.elapsed)).toBe(20)
  expect(Math.round(p.projected)).toBe(250)
  expect(p.limitInMs).toBe(3_600_000)
  expect(cells(p)).toEqual({ state: 'over', used: 10, gap: 0, tail: 10, free: 0 })
})

test('tight: projection 85-100% draws orange only, no tail', () => {
  // 20% gone, 18% used -> projected 90%
  const p = pace({ kind: 'five_hour', percentUsed: 18, resetsAt: at(4) }, now)!
  expect(cells(p)).toEqual({ state: 'tight', used: 4, gap: 16, tail: 0, free: 0 })
})

test('under: green tail runs back from the end to the projection', () => {
  // half the week gone, 10% used -> projected 20%
  const p = pace({ kind: 'seven_day', percentUsed: 10, resetsAt: at(84) }, now)!
  expect(p.limitInMs).toBeNull()
  expect(cells(p)).toEqual({ state: 'under', used: 2, gap: 2, tail: 16, free: 0 })
})

test('unknown window is skipped', () => {
  expect(pace({ kind: 'spend_limit', percentUsed: 5, resetsAt: at(1) }, now)).toBeNull()
})

test('svg bar: over draws red under used, under draws green from the end back', () => {
  const over = barSvg(pace({ kind: 'five_hour', percentUsed: 50, resetsAt: at(4) }, now)!, 1000)
  expect(over).toContain('width="1000" height="6" rx="3" ry="3" fill="#E5484D"')
  expect(over).toContain('width="500" height="6" rx="3" ry="3" fill="#D97757"')
  const under = barSvg(pace({ kind: 'seven_day', percentUsed: 10, resetsAt: at(84) }, now)!, 1000)
  expect(under).toContain('x="200" y="0" width="800"')
  expect(under).toContain('fill="#3FB27F"')
})

test('extrapolate moves used along the average rate, forecast unchanged', () => {
  // measured: 1h into 5h, 10% used (rate 10%/h); 1h later -> 20%
  const l = { kind: 'five_hour', percentUsed: 10, resetsAt: at(4) }
  const later = extrapolate(l, now, now + 3_600_000)
  expect(Math.round(later.percentUsed)).toBe(20)
  expect(Math.round(pace(later, now + 3_600_000)!.projected)).toBe(Math.round(pace(l, now)!.projected))
  expect(extrapolate(l, 0, now + 1)).toBe(l) // no reading time: unchanged
})

test('svg bar glides 2s from what was shown, then drifts to the forecast at reset', () => {
  const p = pace({ kind: 'seven_day', percentUsed: 10, resetsAt: at(84) }, now)! // forecast 20%
  const svg = barSvg(p, 1000, { used: 5, proj: 30 })
  expect(svg).toContain('from="50" to="100" dur="2s"') // used glides 5% -> 10%
  expect(svg).toContain('attributeName="x" from="300" to="200"') // green start glides 30% -> 20%
  expect(svg).toContain(`from="100" to="200" begin="2s" dur="${84 * 3600}s"`) // average drift to 20% by reset
  expect(barSvg(p, 1000)).not.toContain('dur="2s"') // nothing to glide from: no glide
})

test('svg bar drifts at a given rate up to its cap', () => {
  const p = pace({ kind: 'five_hour', percentUsed: 30, resetsAt: at(3) }, now)!
  // 1% per minute, capped at the next whole point (31%): one minute
  expect(barSvg(p, 1000, undefined, { rate: 1 / 60_000, cap: 31 })).toContain('from="300" to="310" begin="2s" dur="60s"')
})

test('shownAt follows a drawn drift and stops at its cap', () => {
  const d = { from: 10, rate: 1 / 60_000, cap: 12, at: now, proj: 40 }
  expect(shownAt(d, now - 1000).used).toBe(10) // still gliding
  expect(shownAt(d, now + 60_000).used).toBe(11)
  expect(shownAt(d, now + 600_000).used).toBe(12)
})

test('recent rate from the last 15 minutes of readings, reset on a drop', () => {
  let h = addReading([], { t: now, used: 10 })
  expect(recentRate(h, now)).toBeUndefined()
  h = addReading(h, { t: now + 120_000, used: 12 })
  expect(recentRate(h, now + 120_000)).toBe(2 / 120_000)
  expect(recentRate(h, now + 20 * 60_000)).toBeUndefined() // readings too old
  expect(addReading(h, { t: now + 180_000, used: 1 })).toEqual([{ t: now + 180_000, used: 1 }])
})
