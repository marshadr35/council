import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { GLOW, effortTier, pips, speedOf, threadOf } from '../hooks/desk'
import { perGuest } from '../hooks/parse'
import type { ChatEntry, Chats } from '../types'
import { AGY, CODEX_ASK, RUN, engine, isAgy, onDisk, settle } from './kit'

// The desktop app's pane (desk.tsx). The terminal's keeps its own tests, untouched.

const DESK = (surface: 'desktop' | 'vscode', columns: number, placement: 'dock' | 'widget' = 'dock') =>
  ({
    plugin: 'council',
    component: 'Pane',
    requestId: 'council',
    surface,
    props: { title: 'Council', isFocused: true, bodyColumns: columns, placement, scroll: { offset: 0, bodyRows: 40 }, view: {} },
  }) as const

const entry = (over: Partial<ChatEntry> & Pick<ChatEntry, 'id' | 'from' | 'at'>): ChatEntry => ({ text: '', status: 'done', actions: [], live: '', ms: 0, tokens: 0, ...over })

/** Codex set to GPT-6.2-Sol at xhigh, agy to Gemini 4 Neon at high, as each CLI's own settings say; drawn in the desktop app. */
function models(on: On): void {
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  onDisk(on, {
    'config.toml': 'model = "gpt-6.2-sol"\nmodel_reasoning_effort = "xhigh"\n',
    'antigravity-cli\\settings.json': '{ "model": "Gemini 4 Neon (High)" }',
  })
}

test('one thread: a message to both shows once, then both replies, each knowing what it answers', () => {
  const chats: Chats = {
    ...perGuest(() => []),
    gpt: [
      entry({ id: 'p1', from: 'person', at: 1000, text: 'hi' }),
      entry({ id: 'r1', from: 'guest', at: 1001, text: 'hello' }),
      entry({ id: 'p3', from: 'person', at: 9000, text: 'hi' }),
      entry({ id: 'r3', from: 'guest', at: 9001, text: 'again' }),
    ],
    gemini: [
      entry({ id: 'n0', from: 'note', at: 500, text: 'new conversation' }),
      entry({ id: 'p2', from: 'person', at: 1003, text: 'hi' }),
      entry({ id: 'r2', from: 'guest', at: 1004, text: 'hey' }),
    ],
  }
  const items = threadOf(chats)
  expect(items.map(i => i.key)).toEqual(['n-n0', 'm-p1', 'r-r1', 'r-r2', 'm-p3', 'r-r3'])
  const [, both, r1, r2, alone, r3] = items
  expect(both?.kind === 'msg' ? both.lanes : null).toEqual(['gpt', 'gemini'])
  // Gemini's reply answers the shared message, though Gemini's own copy of it was folded in.
  expect(r1?.kind === 'reply' ? r1.ask : null).toBe('m-p1')
  expect(r2?.kind === 'reply' ? r2.ask : null).toBe('m-p1')
  // The same words sent later, to GPT alone, are a message of their own.
  expect(alone?.kind === 'msg' ? alone.lanes : null).toEqual(['gpt'])
  expect(r3?.kind === 'reply' ? r3.ask : null).toBe('m-p3')
})

test('a lane keeps its own order even when a queued reply started late', () => {
  const chats: Chats = {
    ...perGuest(() => []),
    gpt: [
      entry({ id: 'a', from: 'person', at: 1000, text: 'one' }),
      entry({ id: 'ra', from: 'guest', at: 1000, text: 'r one' }),
      entry({ id: 'b', from: 'person', at: 2000, text: 'two' }),
      entry({ id: 'rb', from: 'guest', at: 8000, text: 'r two' }),
      entry({ id: 'c', from: 'person', at: 3000, text: 'three' }),
      entry({ id: 'rc', from: 'guest', at: 3000, status: 'queued' }),
    ],
    gemini: [],
  }
  expect(threadOf(chats).map(i => i.key)).toEqual(['m-a', 'r-ra', 'm-b', 'r-rb', 'm-c', 'r-rc'])
})

test('speed, effort tiers and pips', () => {
  expect(speedOf({ ms: 10_000, tokensOut: 412 })).toBe('41 tok/s')
  expect(speedOf({ ms: 60_000, tokensOut: 412 })).toBe('6.9 tok/s')
  expect(speedOf({ ms: 60_000 })).toBeNull()
  expect(speedOf({ ms: 100, tokensOut: 50 })).toBeNull()
  expect([null, 'minimal', 'low', 'medium', 'high', 'xhigh', 'ultra', 'odd'].map(effortTier)).toEqual([2, 0, 1, 2, 3, 4, 5, 2])
  expect(pips(3)).toBe('▰▰▰▱▱')
  // Each level up glows at least as far as the one below, and only from medium.
  expect(GLOW.slice(0, 2)).toEqual([0, 0])
  expect([...GLOW].sort((x, y) => x - y)).toEqual([...GLOW])
})

test('desktop: /council says nothing of alt+c; a reply names its model and effort and how fast it came', async ($, on) => {
  const spawned: string[][] = []
  models(on)
  const clock = engine(on, spawned, argv => (isAgy(argv) ? AGY : CODEX_ASK), { slow: () => 2000 })
  await $.session.start({ cwd: 'C:\\proj', surface: 'desktop', isInteractive: true })
  const opened = await $.command.run({ ...RUN, command: 'council', args: 'triminal' })
  expect(opened.text).toMatch(/^Council open/)
  expect(opened.text).not.toMatch(/alt\+c/)

  const asked = $.command.run({ ...RUN, command: 'ask', args: 'gpt what is 2+2?' })
  await settle(clock, 30)
  await asked

  const ui = await $.ui.mount(DESK('desktop', 72))
  expect(await ui.find({ type: 'Text', text: 'GPT-6.2-Sol · xhigh effort' })).toBeDefined()
  // Codex said 5 output tokens over the 2 s the reply took.
  expect(await ui.find({ type: 'Text', text: /^2s · 5 tokens · 2\.5 tok\/s$/ })).toBeDefined()
  // The newest reply keeps its actions in view.
  expect((await ui.find({ type: 'Button', text: '→ Claude' }))?.key).toMatch(/^claude-reply/)
  expect(await ui.find({ type: 'Button', text: '→ Gemini' })).toBeDefined()
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test('desktop: the box takes the colour of the model it goes to and glows by effort; Both leans each glow its way', async ($, on) => {
  const spawned: string[][] = []
  models(on)
  engine(on, spawned, () => CODEX_ASK)
  await $.session.start({ cwd: 'C:\\proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ ...RUN, command: 'council', args: 'triminal' })
  const ui = await $.ui.mount(DESK('desktop', 72))

  await ui.press({ key: 'to-gpt' })
  expect((await ui.find({ type: 'Box', key: 'composer' }))?.props.borderColor).toBe('planMode')
  // xhigh: tier 4.
  expect((await ui.find({ type: 'Box', key: 'glow-gpt' }))?.props.blur).toBe(GLOW[4])
  expect(await ui.find({ type: 'Box', key: 'glow-gemini' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'effort-gpt' }))?.text).toMatch(/▰▰▰▰▱ xhigh/)

  await ui.press({ key: 'to-gemini' })
  expect((await ui.find({ type: 'Box', key: 'composer' }))?.props.borderColor).toBe('merged')
  expect((await ui.find({ type: 'Box', key: 'glow-gemini' }))?.props.blur).toBe(GLOW[3])

  await ui.press({ key: 'to-both' })
  expect((await ui.find({ type: 'Box', key: 'composer' }))?.props.borderColor).toBe('promptBorder')
  expect((await ui.find({ type: 'Box', key: 'glow-gpt' }))?.props.left).toBe(-1)
  expect((await ui.find({ type: 'Box', key: 'glow-gemini' }))?.props.left).toBe(1)
  expect((await ui.find({ type: 'Button', key: 'effort-gemini' }))?.text).toMatch(/^Gemini ▰▰▰▱▱ high/)
  await ui.unmount()

  // VS Code draws no glow: there a blur would be a second line round the box.
  const code = await $.ui.mount(DESK('vscode', 72))
  expect(await code.find({ type: 'Box', key: 'glow-gpt' })).toBeUndefined()
  expect(await code.find({ type: 'Box', key: 'composer' })).toBeDefined()
  await code.unmount()
})

test('desktop: Work shows a card per job, the minimized pane a glance', async ($, on) => {
  const spawned: string[][] = []
  models(on)
  const clock = engine(on, spawned, () => CODEX_ASK, { slow: () => 5000 })
  const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  on('model.fork', () => ({ value: { isAnswered: true, text: 'Claude thinks so.', usage } as never }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: 'C:\\proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ ...RUN, command: 'council', args: 'work' })
  const ui = await $.ui.mount(DESK('desktop', 72))
  expect(await ui.find({ type: 'Text', text: /^No jobs yet/ })).toBeDefined()
  const started = $.command.run({ ...RUN, command: 'roundtable', args: '1 is the retry policy right?' })
  await settle(clock, 5)
  expect(await ui.find({ type: 'Text', text: 'Roundtable' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'is the retry policy right?' })).toBeDefined()
  await settle(clock, 200)
  await started
  await ui.press({ key: 'tab-talk' })
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeDefined()
  await ui.unmount()

  const glance = await $.ui.mount(DESK('desktop', 40, 'widget'))
  expect(await glance.find({ type: 'Text', text: 'GPT ready' })).toBeDefined()
  await glance.unmount()
})
