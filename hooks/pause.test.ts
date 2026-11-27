import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-11-27T12:00:00Z')
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString()

async function setup($: any, on: any, weeklyUsed: number) {
  on('clock.now', () => ({ value: NOW }))
  on('session.usage', () => ({
    value: { startedAt: NOW, context: {}, rateLimits: [{ kind: 'seven_day', percentUsed: weeklyUsed, resetsAt: at(84) }] },
  }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
}

test('no green on the weekly bar: the agent is told to pause, once', async ($, on) => {
  await setup($, on, 60) // half the week gone, 60% used -> over pace
  const first = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(first.context?.join(' ')).toContain('Pause the work now')
  const second = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(second.context ?? []).toHaveLength(0)
})

test('green on the weekly bar: nothing is added', async ($, on) => {
  await setup($, on, 10) // projected 20% -> green
  const r = await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(r.context ?? []).toHaveLength(0)
})
