import { expect, test } from 'claude-code/testing'

import { footFit, headLabel, laneHeights } from '../hooks/talk'
import { AGY, AGY_EXE, CODEX_ASK, codexSays, copied, engine, isAgy, paneAt, said, settle, stdins, toasts } from './kit'

// The docked pane at the person's real size.
const REAL = paneAt(46, 37)
const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const

// Made-up lists in the shapes Codex's app server and agy give (28 Nov 2026).
const effortsOf = (...levels: string[]): { reasoningEffort: string; description: string }[] => levels.map(e => ({ reasoningEffort: e, description: `${e} effort` }))
const MODELS = {
  data: [
    { id: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', description: 'Fast, go-to model for coding and everyday work.', hidden: false, isDefault: true, supportedReasoningEfforts: effortsOf('low', 'medium', 'high', 'xhigh', 'max', 'ultra') },
    { id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra', description: 'Thinks longer.', hidden: false, isDefault: false, supportedReasoningEfforts: effortsOf('low', 'medium', 'high') },
    { id: 'gpt-6.0-old', displayName: 'GPT-6.0', description: 'Retired.', hidden: true, isDefault: false, supportedReasoningEfforts: effortsOf('low') },
  ],
}
const FAMILIES = ['gemini-4-neon-low', 'gemini-4-neon-medium', 'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-carbon-low', 'gemini-4-carbon-medium', 'gemini-4-carbon-high']
  .map(id => `${id}\t${id.replace('gemini-4-', 'Gemini 4 ').replace(/-(\w+)$/, ' ($1)')}`)
  .join('\n')
// Saved Codex chats: one of the person's own, three days old, and the lane chat CODEX_ASK's runs keep.
const NOW = 1_795_862_000_000
const THREAD = '01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5'
const CHATS = {
  data: [
    { id: 'thr-garden', name: 'Plan the garden', preview: 'Help me plan the garden beds', cwd: 'C:\\Users\\me\\notes', updatedAt: NOW / 1000 - 3 * 86_400, ephemeral: false, source: 'cli', parentThreadId: null },
    { id: THREAD, name: null, preview: '[How this conversation works]\nYou are GPT.', cwd: 'C:\\proj', updatedAt: NOW / 1000 - 600, ephemeral: false, source: 'exec', parentThreadId: null },
  ],
}
// Plan limits: Codex's 5-hour and weekly windows, and agy's Gemini group (14% of the week used).
const LIMITS = (weekly: number): unknown => ({
  rateLimits: {
    limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: NOW / 1000 + 4 * 3600 },
    secondary: { usedPercent: weekly, windowDurationMins: 10080, resetsAt: NOW / 1000 + 5 * 86_400 },
    credits: { hasCredits: false, unlimited: false, balance: '0' },
    planType: 'plus',
  },
})
const AGY_USAGE = JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.86, reset_time: new Date(NOW + 5 * 86_400_000).toISOString() },
            { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.99, reset_time: new Date(NOW + 4 * 3_600_000).toISOString() },
          ],
        },
      ],
    },
  },
})
/** The lookups: Codex's app server through `node -e`, `agy models` and agy's `/usage`. */
const answers =
  (o: { weekly?: number } = {}) =>
  (argv: readonly string[]): { exitCode: number; stdout: string } | undefined => {
    if (argv.includes('-e')) {
      const mode = argv[argv.length - 1]
      const result = mode === 'models' ? MODELS : mode === 'chats' ? CHATS : mode === 'limits' ? LIMITS(o.weekly ?? 18) : { data: [] }
      return { exitCode: 0, stdout: `${JSON.stringify({ ok: true, result })}\n` }
    }
    if (argv[0] === AGY_EXE && argv[1] === 'models') return { exitCode: 0, stdout: FAMILIES }
    if (argv[0] === AGY_EXE && argv.includes('/usage')) return { exitCode: 0, stdout: AGY_USAGE }
    return undefined
  }
const lookups = answers()
type Finder = { findAll(q: { type: 'Button' }): Promise<readonly { key?: string | undefined }[]> }
/** The keys of the Buttons drawn now whose key starts with `prefix`, in drawing order. */
const keysLike = async (ui: Finder, prefix: string): Promise<string[]> =>
  (await ui.findAll({ type: 'Button' })).flatMap(b => (b.key !== undefined && b.key.startsWith(prefix) ? [b.key] : []))

test('typing / lists the essentials; /re narrows to resume and review; /de fills the field', async ($, on) => {
  const spawned: string[][] = []
  engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  expect(await keysLike(ui, 'menu-')).toEqual([])
  await ui.input({ key: 'say-all', text: '/', kind: 'change' })
  expect(await keysLike(ui, 'menu-')).toEqual(['menu-model', 'menu-effort', 'menu-resume', 'menu-new', 'menu-usage', 'menu-stop'])
  await ui.input({ key: 'say-all', text: '/re', kind: 'change' })
  expect(await keysLike(ui, 'menu-')).toEqual(['menu-resume', 'menu-review'])
  expect((await ui.find({ type: 'Button', key: 'menu-resume' }))?.text).toMatch(/^\/resume\s+continue a past chat/)
  // A space means words follow: the menu goes.
  await ui.input({ key: 'say-all', text: '/review this', kind: 'change' })
  expect(await keysLike(ui, 'menu-')).toEqual([])
  // A command that needs words fills the field instead of running.
  await ui.input({ key: 'say-all', text: '/de', kind: 'change' })
  await ui.press({ key: 'menu-debate' })
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.value).toBe('/debate ')
  expect(spawned.length).toBe(0)
  await ui.unmount()
})

test("the model picker sets GPT's model, and the next message uses it", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/', kind: 'change' })
  await ui.press({ key: 'menu-model' })
  await settle(clock)
  // Codex's own setting first; hidden models left out; Gemini's lane untouched.
  expect(await keysLike(ui, 'pick-gpt-')).toEqual(['pick-gpt-default', 'pick-gpt-gpt-6.2-sol', 'pick-gpt-gpt-6.2-astra'])
  expect(await keysLike(ui, 'pick-gemini-')).toEqual([])
  expect(await keysLike(ui, 'menu-')).toEqual([])
  await ui.press({ key: 'pick-gpt-gpt-6.2-astra' })
  expect((await ui.find({ type: 'Button', key: 'model-gpt' }))?.text).toMatch(/GPT 6\.2-Astra/)
  expect(await ui.find({ type: 'Text', text: 'GPT now uses GPT-6.2-Astra' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeUndefined()
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  expect(spawned[0]?.join(' ')).toContain('model=gpt-6.2-astra')
  await ui.unmount()
})

test("Gemini's effort list is its family's; a family without xhigh drops to high", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => AGY, { run: lookups })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gemini' })
  await ui.input({ key: 'say-all', text: '/effort xhigh' })
  await ui.press({ key: 'model-gemini' })
  await settle(clock)
  expect(await keysLike(ui, 'pick-gemini-')).toEqual(['pick-gemini-default', 'pick-gemini-gemini-4-neon', 'pick-gemini-gemini-4-carbon'])
  await ui.press({ key: 'pick-gemini-gemini-4-carbon' })
  expect(await ui.find({ type: 'Text', text: /drops to high/ })).toBeDefined()
  await ui.press({ key: 'effort-gemini' })
  await settle(clock)
  expect(await keysLike(ui, 'pick-gemini-')).toEqual(['pick-gemini-low', 'pick-gemini-medium', 'pick-gemini-high'])
  await ui.press({ key: 'cancel-gemini' })
  expect(await ui.find({ type: 'Button', key: 'cancel-gemini' })).toBeUndefined()
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const argv = spawned[0] ?? []
  expect(argv[argv.indexOf('--model') + 1]).toBe('gemini-4-carbon')
  expect(argv[argv.indexOf('--effort') + 1]).toBe('high')
  await ui.unmount()
})

test("with Both, /model opens a picker in each lane; a change of To closes them; GPT's efforts leave out ultra", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.input({ key: 'say-all', text: '/model' })
  await settle(clock)
  expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'cancel-gemini' })).toBeDefined()
  await ui.press({ key: 'to-gpt' })
  expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'cancel-gemini' })).toBeUndefined()
  await ui.input({ key: 'say-all', text: '/effort' })
  await settle(clock)
  expect(await keysLike(ui, 'pick-gpt-')).toEqual(['pick-gpt-low', 'pick-gpt-medium', 'pick-gpt-high', 'pick-gpt-xhigh', 'pick-gpt-max'])
  expect(spawned.length).toBe(0)
  await ui.unmount()
})

test('a lookup that fails says so and offers retry; sending still works and closes the picker', async ($, on) => {
  const spawned: string[][] = []
  let asked = 0
  const fail = (argv: readonly string[]): { exitCode: number; stdout: string; stderr: string } | undefined => {
    if (!argv.includes('-e')) return undefined
    asked += 1
    return { exitCode: 1, stdout: '', stderr: 'boom' }
  }
  const clock = engine(on, spawned, () => CODEX_ASK, { run: fail })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'model-gpt' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: /Codex didn't answer/ })).toBeDefined()
  await ui.press({ key: 'retry-gpt' })
  await settle(clock)
  expect(asked).toBe(2)
  expect(await ui.find({ type: 'Button', key: 'retry-gpt' })).toBeDefined()
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  expect(await ui.find({ type: 'Button', key: 'retry-gpt' })).toBeUndefined()
  await ui.unmount()
})

test('/resume lists saved chats and continues the one picked, introducing the setup', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'resume-gpt' })
  await settle(clock)
  // Newest first; council's own lane chat is listed under the name council knows it by.
  expect(await keysLike(ui, 'pick-gpt-')).toEqual([`pick-gpt-${THREAD}`, 'pick-gpt-thr-garden'])
  expect((await ui.find({ type: 'Button', key: 'pick-gpt-thr-garden' }))?.text).toMatch(/Plan the garden.*notes · 3 d/)
  await ui.press({ key: 'pick-gpt-thr-garden' })
  expect(await ui.find({ type: 'Text', text: `Resumed "Plan the garden" · 3 days ago. Earlier messages aren't shown here.` })).toBeDefined()
  expect((await ui.findAll({ type: 'Markdown' })).length).toBe(0)
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const argv = spawned[0] ?? []
  expect(argv).toContain('resume')
  expect(argv).toContain('thr-garden')
  // A chat council never spoke in hears the setup first.
  expect(stdins[0]?.startsWith('[How this conversation works]')).toBe(true)
  await ui.unmount()
})

test('resuming a council chat needs no setup again; a busy lane refuses /resume and /new', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW, slow: () => (spawned.length === 2 ? 60_000 : 0) })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'first question' })
  await settle(clock)
  await ui.input({ key: 'say-all', text: '/new' })
  await ui.press({ key: 'resume-gpt' })
  await settle(clock)
  expect((await ui.find({ type: 'Button', key: `pick-gpt-${THREAD}` }))?.text).toMatch(/first question/)
  await ui.press({ key: `pick-gpt-${THREAD}` })
  await ui.input({ key: 'say-all', text: 'hi' })
  await clock.advance(200)
  expect(stdins[1]).toBe('From the person:\nhi')
  expect(spawned[1]).toContain(THREAD)
  // That reply is still running: the lane keeps its chat.
  await ui.input({ key: 'say-all', text: '/resume' })
  await ui.input({ key: 'say-all', text: '/new' })
  expect((await ui.findAll({ type: 'Text', text: /stop the reply first/ })).length).toBe(2)
  expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeUndefined()
  await clock.advance(61_000)
  await settle(clock)
  await ui.input({ key: 'say-all', text: 'and then?' })
  await settle(clock)
  expect(spawned[2]).toContain(THREAD)
  await ui.unmount()
})

test('chat titles never leave the pane', async ($, on) => {
  const spawned: string[][] = []
  const appended: unknown[] = []
  on('session.append', (_, e, next) => {
    appended.push(e)
    return next(e)
  })
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'resume-gpt' })
  await settle(clock)
  await ui.press({ key: 'pick-gpt-thr-garden' })
  await ui.input({ key: 'say-all', text: '/usage' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  const sent = [...stdins, ...spawned.map(a => a.join(' '))].join('\n').toLowerCase()
  expect(sent).not.toContain('plan the garden')
  expect(appended).toEqual([])
  await ui.unmount()
})

test("/usage shows each plan's windows; the meter shows the fuller one", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  // No meter until the first check.
  expect(await ui.find({ type: 'Button', key: 'usage-gpt' })).toBeUndefined()
  await ui.input({ key: 'say-all', text: '/usage' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: 'Usage · Plus plan' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '5 hours    ░░░░░░░░   0%  resets in 4 h' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'This week  █░░░░░░░  18%  resets in 5 d' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Usage · Gemini' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^This week .* 14%/ })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'usage-gpt' }))?.text.trim()).toBe('wk 18%')
  expect((await ui.find({ type: 'Button', key: 'usage-gemini' }))?.text.trim()).toBe('wk 14%')
  // The meter is /usage for its lane.
  await ui.press({ key: 'usage-gemini' })
  await settle(clock)
  expect((await ui.findAll({ type: 'Text', text: /^This week .* 14%/ })).length).toBe(2)
  expect(spawned.length).toBe(0)
  await ui.unmount()
})

test('the meter refreshes after a reply only when stale, and warns near the limit', async ($, on) => {
  const spawned: string[][] = []
  let checks = 0
  const near = answers({ weekly: 80 })
  const run = (argv: readonly string[]): { exitCode: number; stdout: string } | undefined => {
    if (argv.includes('-e') && argv[argv.length - 1] === 'limits') checks += 1
    return near(argv)
  }
  const clock = engine(on, spawned, () => CODEX_ASK, { run, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(checks).toBe(1)
  expect((await ui.find({ type: 'Text', text: /wk 80%/ }))?.props.color).toBe('warning')
  await ui.input({ key: 'say-all', text: 'and again' })
  await settle(clock)
  expect(spawned.length).toBe(2)
  expect(checks).toBe(1)
  await clock.advance(3 * 60_000)
  await ui.input({ key: 'say-all', text: 'later' })
  await settle(clock)
  expect(checks).toBe(2)
  await ui.unmount()
})

/** Claude's side of the conversation, as session.messages hands it. */
const turn = (role: 'user' | 'assistant', text: string): unknown => ({ role, text, toolUses: [] })

test("check Claude's answer sends the last answer, masked, to the To models", async ($, on) => {
  const spawned: string[][] = []
  let messages: unknown[] = [turn('user', 'is this right?')]
  on('session.messages', () => ({ value: [...messages] as never }))
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'check' })
  await settle(clock)
  expect(toasts).toContain("Claude hasn't answered yet")
  expect(spawned.length).toBe(0)
  messages = [...messages, turn('assistant', 'Use 250 ms. Key sk-proj-abcdefghijklmnopqrstuvwx1234 works.')]
  await ui.press({ key: 'check' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  expect(stdins[0]).toContain('Claude just answered me')
  expect(stdins[0]).toContain('is this right?')
  expect(stdins[0]).toContain('[hidden]')
  expect(stdins[0]).not.toContain('sk-proj')
  expect(await ui.find({ type: 'Text', text: "checking Claude's answer" })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^“Use 250 ms\. Key \[hidden\]/ }))?.props.italic).toBe(true)
  await ui.unmount()
})

test('+ context rides on one message, then turns off', async ($, on) => {
  const spawned: string[][] = []
  const messages = [turn('user', 'what timeout should I use?'), turn('assistant', 'Try 250 ms; mail me at a.b@example.com')]
  on('session.messages', () => ({ value: [...messages] as never }))
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'ctx' })
  expect((await ui.find({ type: 'Button', key: 'ctx' }))?.text).toMatch(/✓ context/)
  await ui.input({ key: 'say-all', text: 'one more thing' })
  await settle(clock)
  expect(stdins[0]).toContain("[Context: the person's recent conversation with Claude")
  expect(stdins[0]).toContain('Try 250 ms')
  expect(stdins[0]).not.toContain('example.com')
  expect(stdins[0]?.endsWith('one more thing')).toBe(true)
  // Short enough for a 46-column lane: the spec's wording ran 3 columns past it.
  expect(await ui.find({ type: 'Text', text: '⎿ + context: the last 2 messages' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'ctx' }))?.text).toMatch(/\+ context/)
  await ui.input({ key: 'say-all', text: 'and plain' })
  await settle(clock)
  expect(stdins[1]).not.toContain('[Context:')
  await ui.unmount()
})

test('→ Claude hands the reply to Claude as a note and marks it', async ($, on) => {
  const spawned: string[][] = []
  const appended: { type: string; text: string }[] = []
  on('session.append', (_, e, next) => {
    appended.push({ type: e.message.type, text: e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('') })
    return next(e)
  })
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'two plus two?' })
  await settle(clock)
  const replyKey = (await keysLike(ui, 'claude-'))[0] ?? ''
  await ui.press({ key: replyKey })
  await settle(clock)
  expect(appended.length).toBe(1)
  expect(appended[0]?.type).toBe('user')
  expect(appended[0]?.text).toBe('The person shared GPT\'s reply from the Council pane (asked: "two plus two?"):\n\nfour')
  expect(await ui.find({ type: 'Text', text: /✓ sent to Claude/ })).toBeDefined()
  expect(toasts).toContain('Claude will see it with your next message')
  await ui.unmount()
})

test("Claude's ask never goes into a chat resumed from the person's own history", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/resume' })
  await settle(clock)
  await ui.press({ key: 'pick-gpt-thr-garden' })
  const asked = $.tool.call({ tool: 'mcp__council__ask', guest: 'gpt', question: 'is the retry right?' } as never)
  await settle(clock)
  await asked
  expect(spawned.length).toBe(1)
  expect(spawned[0]).not.toContain('thr-garden')
  expect(stdins[0]).toContain('[How this conversation works]')
  expect(await ui.find({ type: 'Text', text: /Claude asked in a new chat; your resumed chat stays yours/ })).toBeDefined()
  await ui.unmount()
})

test('a long picker pages with more, and cancel always shows', async ($, on) => {
  const spawned: string[][] = []
  const many = {
    data: Array.from({ length: 15 }, (_, i) => ({ id: `thr-${i}`, name: `Chat ${i}`, preview: 'x', cwd: 'C:\\notes', updatedAt: NOW / 1000 - (i + 1) * 3600, ephemeral: false, source: 'cli', parentThreadId: null })),
  }
  const run = (argv: readonly string[]): { exitCode: number; stdout: string } | undefined =>
    argv.includes('-e') && argv[argv.length - 1] === 'chats' ? { exitCode: 0, stdout: `${JSON.stringify({ ok: true, result: many })}\n` } : lookups(argv)
  const clock = engine(on, spawned, () => CODEX_ASK, { run, now: NOW })
  await $.session.start(START)
  for (const size of [REAL, paneAt(36, 20)]) {
    const ui = await $.ui.mount(size)
    await ui.input({ key: 'say-all', text: '/resume' })
    await settle(clock)
    expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'pick-gpt-thr-14' })).toBeUndefined()
    for (let i = 0; i < 15 && (await ui.find({ type: 'Button', key: 'pick-gpt-thr-14' })) === undefined; i++) await ui.press({ key: 'more-gpt' })
    expect(await ui.find({ type: 'Button', key: 'pick-gpt-thr-14' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'cancel-gpt' })).toBeDefined()
    await ui.press({ key: 'cancel-gpt' })
    await ui.unmount()
  }
})

test('/usage during a background check waits for it instead of saying nothing', async ($, on) => {
  const spawned: string[][] = []
  let checks = 0
  let clock: ReturnType<typeof engine> | null = null
  const run = async (argv: readonly string[]): Promise<{ exitCode: number; stdout: string } | undefined> => {
    if (argv.includes('-e') && argv[argv.length - 1] === 'limits') {
      checks += 1
      await clock?.sleep(3_000)
    }
    return lookups(argv)
  }
  clock = engine(on, spawned, () => CODEX_ASK, { run, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  await ui.input({ key: 'say-all', text: '/usage' })
  await settle(clock, 40)
  expect(await ui.find({ type: 'Text', text: /didn't say/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Usage · Plus plan' })).toBeDefined()
  expect(checks).toBe(1)
  await ui.unmount()
})

test('border labels fit a 40-column lane', () => {
  // Scrolled, with the meter: the meter gives way to ↓ newest beside the chips, and comes back when there is room.
  expect(footFit({ width: 40, foot: ['xhigh', 'new', 'resume'], isScrolled: true, meter: 'wk 81%' })).toEqual({ newest: '↓ newest', meter: '' })
  expect(footFit({ width: 66, foot: ['xhigh', 'new', 'resume'], isScrolled: true, meter: 'wk 81%' })).toEqual({ newest: '↓ newest', meter: 'wk 81%' })
  expect(footFit({ width: 40, foot: ['xhigh', 'new', 'resume'], isScrolled: false, meter: 'wk 81%' })).toEqual({ newest: '', meter: 'wk 81%' })
  expect(footFit({ width: 30, foot: ['medium', 'new', 'resume'], isScrolled: true, meter: 'wk 81%' })).toEqual({ newest: '↓', meter: '' })
  // The model's name shortens beside a status: " ● " + name + " " from column 2, the status to column width-2.
  const name = headLabel('Gemini 4 Hydrogen Preview', 40, ' pick an effort ')
  expect(2 + 3 + name.length + 1 + 1 + ' pick an effort '.length + 2).toBeLessThanOrEqual(40)
  expect(name.endsWith('…')).toBe(true)
  expect(headLabel('GPT · gpt-6.2-sol', 46, ' ready ')).toBe('GPT · gpt-6.2-sol')
})

test("check reads far enough back to find the question behind Claude's tool calls", async ($, on) => {
  const spawned: string[][] = []
  const tools = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 === 0 ? 'assistant' : 'user', text: '', toolUses: [] }))
  const history = [{ role: 'user', text: 'is this retry backoff right?', toolUses: [] }, ...tools, { role: 'assistant', text: 'Yes, it is.', toolUses: [] }]
  on('session.messages', (_, e) => ({ value: history.slice(-((e as { last?: number }).last ?? history.length)) as never }))
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'check' })
  await settle(clock)
  expect(stdins[0]).toContain('is this retry backoff right?')
  await ui.unmount()
})

test('the tabs sit in the bottom row: 1 and 2 press them, /work opens Work', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  expect((await ui.find({ type: 'Button', key: 'tab-talk' }))?.props.hotkey).toBe('1')
  expect((await ui.find({ type: 'Button', key: 'tab-work' }))?.props.hotkey).toBe('2')
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  // No header row: the session's token total is no longer drawn above the lanes.
  expect(await ui.find({ type: 'Text', text: /^GPT [\d.]+k/ })).toBeUndefined()
  await ui.input({ key: 'say-all', text: '/w', kind: 'change' })
  expect((await ui.find({ type: 'Button', key: 'menu-work' }))?.text).toMatch(/^\/work\s+see jobs$/)
  await ui.input({ key: 'say-all', text: '/work' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: /No jobs yet/ })).toBeDefined()
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeUndefined()
  expect(spawned.length).toBe(1)
  await ui.press({ key: 'tab-talk' })
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test('an empty lane shrinks beside a busy one, and says how to start', async ($, on) => {
  expect(laneHeights(31, 'both', 0, { gpt: true, gemini: false })).toEqual({ gpt: 26, gemini: 5 })
  expect(laneHeights(31, 'gemini', 0, { gpt: true, gemini: false })).toEqual({ gpt: 26, gemini: 5 })
  expect(laneHeights(31, 'both', 0, { gpt: false, gemini: true })).toEqual({ gpt: 5, gemini: 26 })
  expect(laneHeights(31, 'both', 0, { gpt: false, gemini: false })).toEqual(laneHeights(31, 'both', 0))
  // Too short to spare 5 rows: shared as before.
  expect(laneHeights(10, 'both', 0, { gpt: true, gemini: false })).toEqual(laneHeights(10, 'both', 0))
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: 'Ask Gemini below.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '/resume picks up a past chat.' })).toBeDefined()
  await ui.unmount()
})

// ---- 0.6: borders, replies, prompt and menus

/** A Codex run that ran two commands before answering. */
const STEPPED = [
  '{"type":"thread.started","thread_id":"01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5"}',
  JSON.stringify({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'git diff src/net/fetch.ts', aggregated_output: '', exit_code: 0, status: 'completed' } }),
  JSON.stringify({ type: 'item.completed', item: { id: 'c2', type: 'command_execution', command: 'rg retry src', aggregated_output: '', exit_code: 0, status: 'completed' } }),
  JSON.stringify({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'Cap after the jitter.' } }),
  '{"type":"turn.completed","usage":{"input_tokens":29750,"cached_input_tokens":15232,"output_tokens":120}}',
].join('\n')
const FAILED = '{"type":"thread.started","thread_id":"t-x"}\n{"type":"turn.failed","error":{"message":"usage limit reached"}}'

test('lane borders: the seat and its model on top, one timer while replying, effort as a value', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => STEPPED, { run: lookups, now: NOW, slow: () => (spawned.length === 2 ? 60_000 : 0) })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  // Idle: no status word, and an effort chip that reads as a value.
  expect(await ui.find({ type: 'Text', text: /^ ready $/ })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'effort-gpt' }))?.text.trim()).toBe('default effort')
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/effort high' })
  expect((await ui.find({ type: 'Button', key: 'effort-gpt' }))?.text.trim()).toBe('high effort')
  await ui.input({ key: 'say-all', text: '/model gpt-6.2-astra' })
  expect((await ui.find({ type: 'Button', key: 'model-gpt' }))?.text).toMatch(/^ ● GPT 6\.2-Astra $/)
  await ui.input({ key: 'say-all', text: 'first' })
  await settle(clock)
  // Replying, with one more waiting: the time shows once, in the border.
  await ui.input({ key: 'say-all', text: 'second' })
  await ui.input({ key: 'say-all', text: 'third' })
  await clock.advance(2_000)
  expect(await ui.find({ type: 'Text', text: /^ \S \d:\d\d · 1 waiting $/ })).toBeDefined()
  // The only clock is the border's (a finished reply's meta line keeps its own duration).
  expect((await ui.findAll({ type: 'Text', text: /\d:\d\d/ })).filter(t => !t.text.includes('tokens')).length).toBe(1)
  expect(await ui.find({ type: 'Text', text: /^Working… · ran rg retry src$/ })).toBeDefined()
  await ui.unmount()
})

test("replies: the meta line says what it did, one 'sent' mark, a failed reply can be retried", async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => (spawned.length === 1 ? FAILED : STEPPED))
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'and the cap?' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: /usage limit reached/ })).toBeDefined()
  const retry = (await keysLike(ui, 'retry-'))[0] ?? ''
  expect(retry).not.toBe('')
  await ui.press({ key: retry })
  await settle(clock)
  expect(spawned.length).toBe(2)
  expect(stdins[1]?.endsWith('From the person:\nand the cap?')).toBe(true)
  expect(await ui.find({ type: 'Text', text: '  ⎿ 0:00 · 29.9k tokens · ran git diff src/net/fetch.ts, ran rg retry src' })).toBeDefined()
  // → Claude: the button itself says it went; the meta line says so once the reply is no longer the newest.
  const share = (await keysLike(ui, 'claude-'))[0] ?? ''
  await ui.press({ key: share })
  await settle(clock)
  expect((await ui.find({ type: 'Button', key: share }))?.text).toBe('✓ sent to Claude')
  expect(await ui.find({ type: 'Text', text: /→ Claude ✓/ })).toBeUndefined()
  await ui.input({ key: 'say-all', text: 'thanks' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: /^ {2}⎿ 0:00 · 29\.9k tokens · → Claude ✓ · ran git diff/ })).toBeDefined()
  await ui.unmount()
})

test('prompt and menus: names both, typed part bold, Enter runs the top match, pickers open under a rule', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: lookups, now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.placeholder).toBe('Ask GPT and Gemini…')
  await ui.input({ key: 'say-all', text: '/re', kind: 'change' })
  expect((await ui.find({ type: 'Text', text: /^\/re$/ }))?.props.bold).toBe(true)
  // A partial name runs the top match: /res is /resume, /de fills /debate.
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/res' })
  await settle(clock)
  expect(await ui.find({ type: 'Button', key: 'pick-gpt-thr-garden' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^── pick a chat ─+$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ pick a chat $/ })).toBeUndefined()
  await ui.press({ key: 'cancel-gpt' })
  await ui.input({ key: 'say-all', text: '/de' })
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.value).toBe('/debate ')
  await ui.input({ key: 'say-all', text: '/zz' })
  expect(await ui.find({ type: 'Text', text: /no \/zz here/ })).toBeDefined()
  expect(spawned.length).toBe(0)
  await ui.unmount()
  // Wider panes spell out Claude's context.
  const wide = await $.ui.mount(paneAt(66, 40))
  expect((await wide.find({ type: 'Button', key: 'ctx' }))?.text).toBe("+ Claude's context")
  await wide.unmount()
})

test('a usage note colours its bars by how full they are', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { run: answers({ weekly: 80 }), now: NOW })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/usage' })
  await settle(clock)
  expect((await ui.find({ type: 'Text', text: /^██████$/ }))?.props.color).toBe('warning')
  expect(await ui.find({ type: 'Text', text: /^This week  ██████░░  80%/ })).toBeDefined()
  await ui.unmount()
})

test('a reload clears a picker that was loading', async ($, on) => {
  const spawned: string[][] = []
  const box: { clock: ReturnType<typeof engine> | null } = { clock: null }
  const slow = async (argv: readonly string[]): Promise<{ exitCode: number; stdout: string } | undefined> => {
    if (argv.includes('-e')) await box.clock?.sleep(3_600_000)
    return lookups(argv)
  }
  box.clock = engine(on, spawned, () => CODEX_ASK, { run: slow })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'model-gpt' })
  expect(await ui.find({ type: 'Text', text: /asking Codex/ })).toBeDefined()
  await ui.unmount()
  await $.session.start(START)
  const again = await $.ui.mount(REAL)
  expect(await again.find({ type: 'Text', text: /asking Codex/ })).toBeUndefined()
  expect(await again.find({ type: 'Button', key: 'cancel-gpt' })).toBeUndefined()
  await again.unmount()
})

test('To GPT sends to GPT only; Both sends to both', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, argv => (isAgy(argv) ? AGY : CODEX_ASK))
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.placeholder).toBe('Ask GPT and Gemini…')

  await ui.press({ key: 'to-gpt' })
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.placeholder).toBe('Ask GPT…')
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  expect(isAgy(spawned[0] ?? [])).toBe(false)
  expect(stdins[0]?.endsWith('From the person:\nhi')).toBe(true)

  await ui.press({ key: 'to-both' })
  await ui.input({ key: 'say-all', text: 'hello' })
  await settle(clock)
  expect(spawned.length).toBe(3)
  expect(spawned.filter(isAgy).length).toBe(1)
  // Each lane shows the person's message and its own reply.
  expect((await ui.findAll({ type: 'Text', text: 'hello' })).length).toBe(2)
  expect((await ui.findAll({ type: 'Markdown' })).length).toBe(3)
  // The field emptied after sending.
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.value).toBe('')
  await ui.unmount()
})

test('two quick messages to one model wait their turn; /share and /new work', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK)
  const notes: string[] = []
  on('session.append', (_, e, next) => {
    notes.push(e.message.content.map(b => (b.type === 'text' ? b.text : '')).join(''))
    return next(e)
  })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await Promise.all([ui.input({ key: 'say-all', text: 'hi' }), ui.input({ key: 'say-all', text: 'and you?' })])
  await settle(clock)
  expect(spawned.length).toBe(2)
  expect(stdins[0]?.endsWith('From the person:\nhi')).toBe(true)
  // The second waited for the first: it continues the conversation the first one opened.
  expect(spawned[1]).toContain('resume')
  expect(stdins[1]).toBe('From the person:\nand you?')

  await ui.input({ key: 'say-all', text: '/share' })
  expect(notes[0]).toBe('The person shared GPT\'s reply from the Council pane (asked: "and you?"):\n\nfour')

  await ui.input({ key: 'say-all', text: '/new' })
  await ui.input({ key: 'say-all', text: 'fresh start' })
  await settle(clock)
  expect(spawned[2]).not.toContain('resume')
  expect(stdins[2]?.startsWith('[How this conversation works]')).toBe(true)
  expect(await ui.find({ type: 'Text', text: 'new conversation' })).toBeDefined()
  await ui.unmount()
})

test('the old box commands work from the shared prompt: /effort, /model, /both, /pass, /debate', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, argv => (isAgy(argv) ? AGY : CODEX_ASK))
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: '/effort low' })
  await ui.input({ key: 'say-all', text: '/model gpt-mini' })
  await ui.input({ key: 'say-all', text: '/both hello' })
  await settle(clock)
  expect(spawned.length).toBe(2)
  const gptArgv = spawned.find(a => !isAgy(a)) ?? []
  expect(gptArgv.join(' ')).toContain('model_reasoning_effort=low')
  expect(gptArgv.join(' ')).toContain('model=gpt-mini')
  expect(spawned.find(isAgy)?.includes('--effort')).toBe(false)
  // The pane is shut, so each reply is announced.
  expect(toasts.length).toBe(2)

  // /pass follows To: GPT's last reply goes to Gemini.
  await ui.input({ key: 'say-all', text: '/pass be blunt' })
  await settle(clock)
  expect(isAgy(spawned[2] ?? [])).toBe(true)
  expect(said(spawned, 2)).toContain('Here is what GPT told me just now')
  expect(said(spawned, 2)).toContain('> four')
  expect(said(spawned, 2)).toContain('be blunt')

  // /debate runs once whatever To says.
  await ui.input({ key: 'say-all', text: '/debate 2 tabs or spaces?' })
  await settle(clock)
  expect(spawned.length).toBe(7)
  const round2 = [said(spawned, 5), said(spawned, 6)]
  expect(round2.some(t => t.includes('Debate, round 2 of 2. Gemini answered:') && t.includes('> There are 15 files.'))).toBe(true)
  expect(round2.some(t => t.includes('Debate, round 2 of 2. GPT answered:') && t.includes('> four'))).toBe(true)
  expect(await ui.find({ type: 'Text', text: /debate over/ })).toBeDefined()
  await ui.unmount()
})

test('Gemini gets a family and an effort, never a full id with --effort', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => AGY)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gemini' })
  await ui.input({ key: 'say-all', text: '/model gemini-4-carbon-high' })
  await ui.input({ key: 'say-all', text: '/effort low' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const argv = spawned[0] ?? []
  expect(isAgy(argv)).toBe(true)
  expect(argv[argv.indexOf('--effort') + 1]).toBe('low')
  expect(argv[argv.indexOf('--model') + 1]).toBe('gemini-4-carbon')
  expect(argv.join(' ')).not.toContain('carbon-high')
  // The lane names the family in its top border and the level on its effort chip.
  expect(await ui.find({ type: 'Text', text: /Gemini 4 Carbon/ })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'effort-gemini' }))?.text.trim()).toBe('low effort')
  await ui.unmount()
})

test('reply actions: → Gemini passes it, copy copies it, long replies fold', async ($, on) => {
  const spawned: string[][] = []
  const LONG = Array.from({ length: 30 }, (_, i) => `line ${i + 1} of the reply`).join('\n')
  const clock = engine(on, spawned, argv => (isAgy(argv) ? AGY : codexSays(LONG)))
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const buttons = await ui.findAll({ type: 'Button' })
  const key = (prefix: string): string => buttons.find(b => b.key?.startsWith(prefix))?.key ?? `${prefix}missing`

  expect((await ui.find({ type: 'Button', key: key('fold-') }))?.text).toMatch(/^▾ \d+ more lines$/)
  await ui.press({ key: key('fold-') })
  expect((await ui.find({ type: 'Button', key: key('fold-') }))?.text).toBe('▴ show less')

  await ui.press({ key: key('copy-') })
  expect(copied).toEqual([LONG])

  expect((await ui.find({ type: 'Button', key: key('pass-') }))?.text).toBe('→ Gemini')
  await ui.press({ key: key('pass-') })
  await settle(clock)
  expect(isAgy(spawned[1] ?? [])).toBe(true)
  expect(said(spawned, 1)).toContain('Here is what GPT told me just now')
  await ui.unmount()
})

test('a small pane keeps the prompt; a missing CLI is said, and Both skips it', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => CODEX_ASK, { missing: 'gemini' })
  await $.session.start(START)
  const ui = await $.ui.mount(paneAt(36, 20))
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /isn't set up here/ })).toBeDefined()
  // Both names only the model that will get it.
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.placeholder).toBe('Ask GPT…')
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned.length).toBe(1)
  expect(isAgy(spawned[0] ?? [])).toBe(false)
  await ui.unmount()
})

test('lane heights: equal for Both, two-thirds for one model, never squeezed out', async () => {
  const both = laneHeights(31, 'both', 0)
  expect(both.gpt + both.gemini).toBe(31)
  expect(Math.abs(both.gpt - both.gemini)).toBeLessThanOrEqual(1)
  expect(laneHeights(31, 'gemini', 0)).toEqual({ gpt: 10, gemini: 21 })
  const withMenu = laneHeights(31, 'gpt', 6)
  expect(withMenu.gpt + withMenu.gemini).toBe(25)
  expect(withMenu.gemini).toBeGreaterThanOrEqual(6)
  const small = laneHeights(10, 'gpt', 0)
  expect(small.gemini).toBeGreaterThanOrEqual(3)
  expect(small.gpt).toBeGreaterThanOrEqual(3)
})
