import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-11-27T12:00:00Z')
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString()

test('the band draws both windows, red when over, green when under', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW,
      context: {} as never,
      rateLimits: [
        { kind: 'five_hour', percentUsed: 50, resetsAt: at(4) },
        { kind: 'seven_day', percentUsed: 10, resetsAt: at(84) },
      ],
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'usage-pace',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20 } as never,
    })
    if (surface === 'terminal') {
      expect((await ui.find({ type: 'Text', text: /^5h/ }))?.text).toContain('limit in 1h 0m')
      expect(await ui.find({ type: 'Text', text: /^▒{10}$/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^▒{16}$/ })).toBeTruthy()
      expect((await ui.find({ type: 'Text', text: /^week/ }))?.text).toContain('80% will go unused')
    } else {
      expect(await ui.find({ type: 'Text', text: 'Session' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: 'Limit in 1h 0m' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: '~80% will go unused' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: 'Resets in 3d 12h' })).toBeTruthy()
      const tree = JSON.stringify(await ui.drawn())
      expect(tree).toContain('Svg')
      expect(tree).toContain('#E5484D') // red tail on the session bar
      expect(tree).toContain('#3FB27F') // green tail on the weekly bar
    }
    await ui.unmount()
  }
})

test('a bar remembered from another session glides on instead of snapping', async ($, on) => {
  const saved: unknown[] = []
  on('clock.now', () => ({ value: NOW }))
  on('store.get', () => ({ value: { five_hour: { from: 20, rate: 0, cap: 20, at: NOW - 60_000, proj: 100 } } }))
  on('store.set', (_, e) => (saved.push(e), { value: undefined }))
  on('session.usage', () => ({
    value: { startedAt: NOW, context: {} as never, rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: at(4) }] },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({
    plugin: 'usage-pace',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 60 } as never,
  })
  expect(JSON.stringify(await ui.drawn())).toContain('from=\\"200\\" to=\\"500\\" dur=\\"2s\\"') // 20% -> 50%
  expect(saved.length).toBeGreaterThan(0)
  await ui.unmount()
})
