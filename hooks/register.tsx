import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Limit } from '../types'

import { GLIDE_MS, addReading, barSvg, cells, driftEnd, dur, extrapolate, pace, recentRate, shownAt, weeklyPause } from './pace'
import type { Drift, Pace, Reading } from './pace'

const limits = atom({ plugin: 'usage-pace', key: 'limits' } as const, [] as Limit[])
const measuredAt = atom({ plugin: 'usage-pace', key: 'measuredAt' } as const, 0)

export const register: Register = on => {
  // Tell the main agent once per stretch of non-green weekly usage; re-armed when the bar turns green again.
  let told = false
  // How each bar was last drawn, so the next one glides on from where it had drifted to.
  // Kept in $.store too, so a reload or another session starts from there instead of snapping.
  let drawn: Record<string, Drift> = {}
  // Recent readings per window, for the rate while Claude is working.
  const history = new Map<string, Reading[]>()
  const record = (ls: readonly Limit[], t: number) => {
    for (const l of ls) history.set(l.kind, addReading(history.get(l.kind) ?? [], { t, used: l.percentUsed }))
  }

  on('tool.call', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined || r.deny !== undefined || r.isError) return r
    const note = weeklyPause(await read($, limits), await $.clock.now())
    if (note === null) told = false
    if (note === null || told) return r
    told = true
    return { ...r, context: [...(r.context ?? []), note] }
  })

  on('session.start', async ($, e, next) => {
    // Losing the remembered positions only costs one glide, so a store failure must not stop the band.
    drawn = ((await $.store.get('drawn').catch(() => undefined)) ?? {}) as Record<string, Drift>
    const { rateLimits } = await $.session.usage()
    await update($, limits, () => rateLimits)
    const t = await $.clock.now()
    await update($, measuredAt, () => t)
    record(rateLimits, t)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      await update($, limits, () => e.rateLimits)
      const t = await $.clock.now()
    await update($, measuredAt, () => t)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const now = await $.clock.now()
    const at = await read($, measuredAt)
    // Bars move between readings: while Claude works, at the recent rate up to the next whole point
    // (where the next reading lands); otherwise at the window's average rate. "% used" stays measured.
    const rows = (await read($, limits))
      .map(l => {
        const recent = e.props.isWorking ? recentRate(history.get(l.kind) ?? [], now) : undefined
        if (recent === undefined) {
          const p = pace(extrapolate(l, at, now), now)
          return { l, p, drift: p && { rate: p.ratePerMs, cap: driftEnd(p).end } }
        }
        const cap = Math.min(100, l.percentUsed + 1)
        const p = pace({ ...l, percentUsed: Math.min(cap, l.percentUsed + recent * Math.max(0, now - at)) }, now)
        return { l, p, drift: p && { rate: recent, cap } }
      })
      .filter((r): r is { l: Limit; p: Pace; drift: { rate: number; cap: number } } => r.p !== null)
    if (rows.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const tree = (
      <Box flexDirection="column">
        {rows.map(({ l, p, drift }) => {
          const measured = Math.round(l.percentUsed)
          const c = cells(p)
          const resets = `resets in ${dur(p.resetInMs)}`
          const note = c.state === 'over'
            ? p.limitInMs !== null ? `limit in ${dur(p.limitInMs)}, ${resets}` : `ahead of pace, ${resets}`
            : c.state === 'tight'
              ? `just in time, ${resets}`
              : `too low, ~${Math.round(100 - p.projected)}% will go unused, ${resets}`
          const tone = { over: 'error', tight: 'warning', under: 'success' }[c.state]
          const fill = c.state === 'tight' ? 'warning' : 'claude'
          const info = [
            <Text key="used" color={tone}> {measured}% used</Text>,
            <Text key="note" dimColor> · {Math.round(p.elapsed)}% of window gone · {note}</Text>,
          ]
          if (e.surface !== 'terminal') {
            // Graphical surfaces: title and % on one line, a thin rounded SVG bar, then the forecast.
            const els = $.ui.resolve(e)
            const Svg = 'Svg' in els ? els.Svg : undefined
            const last = drawn[l.kind]
            drawn[l.kind] = { from: p.used, rate: drift.rate, cap: drift.cap, at: now + GLIDE_MS, proj: p.projected }
            const forecast = c.state === 'over'
              ? p.limitInMs !== null ? `Limit in ${dur(p.limitInMs)}` : 'Ahead of pace'
              : c.state === 'tight'
                ? 'Just in time'
                : `~${Math.round(100 - p.projected)}% will go unused`
            return (
              <Box key={p.label} flexDirection="column" marginBottom={1}>
                <Box flexDirection="row" justifyContent="space-between">
                  <Text weight="semibold">{p.title}</Text>
                  <Text color={tone} weight="semibold">{measured}% used</Text>
                </Box>
                {Svg && (
                  <Svg
                    source={barSvg(p, e.props.bodyColumns * 7.5, last && shownAt(last, now), drift)}
                    alt={`${p.title}: ${measured}% used, ${forecast}`}
                    height={6}
                    isInteractive
                  />
                )}
                <Box flexDirection="row" justifyContent="space-between">
                  <Text color={tone} size="footnote" wrap="truncate-end">{forecast}</Text>
                  <Text dimColor size="footnote">Resets in {dur(p.resetInMs)}</Text>
                </Box>
              </Box>
            )
          }
          return (
            <Text key={p.label} wrap="truncate-end">
              <Text dimColor>{p.label.padEnd(5)}</Text>
              <Text color={fill}>{'█'.repeat(c.used)}</Text>
              {c.state === 'over' && <Text color="error">{'▒'.repeat(c.tail)}</Text>}
              <Text dimColor>{'░'.repeat(c.gap)}</Text>
              {c.state === 'under' && <Text color="success">{'▒'.repeat(c.tail)}</Text>}
              <Text dimColor>{'░'.repeat(c.free)}</Text>
              {info}
            </Text>
          )
        })}
      </Box>
    )
    if (e.surface !== 'terminal') await $.store.set('drawn', drawn).catch(() => undefined)
    return tree
  })
}
