import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { parseCmdcChats, parseCmdcConfig, parseCmdcLevels, parseCmdcModels } from '../hooks/lookups'
import { AGY, CODEX_ASK, RUN, cmdcSays, engine, isAgy, isCmdc, onDisk, paneAt, settle } from './kit'

const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const
const ALL = { lineup: ['gpt', 'gemini', 'commandcode'] }
const reply = (argv: readonly string[]): string => (isCmdc(argv) ? cmdcSays('cmdc says hi') : isAgy(argv) ? AGY : CODEX_ASK)
const shown = async (ui: { drawn(): Promise<unknown> }): Promise<string> => JSON.stringify(await ui.drawn())

// As `cmdc --list-models` and an unknown effort answer here (CommandCode, 2026-12-12), trimmed.
const MODELS = `Available models  ·  116 models

Open Source

deepseek/deepseek-v4-pro                hybrid-attention long-context reasoning
subquadratic/subq-savant-1.4:free       FREE long-context agentic coding
moonshotai/kimi-k3                      long-horizon coding & knowledge work with 1M context
`

test("CommandCode's lists: free models first, its effort levels, its settings, its chats", () => {
  const models = parseCmdcModels(MODELS)
  expect(models.map(m => m.id)).toEqual(['subquadratic/subq-savant-1.4:free', 'deepseek/deepseek-v4-pro', 'moonshotai/kimi-k3'])
  expect(models[0]?.detail).toBe('free · long-context agentic coding')
  expect(parseCmdcLevels('Unknown effort "council-probe". Supported: low, high, max.')).toEqual(['low', 'high', 'max'])
  expect(parseCmdcLevels('something broke')).toBeNull()
  expect(parseCmdcConfig('not json')).toEqual({ model: null, efforts: {} })
  const chats = parseCmdcChats([{ id: 'a', cwd: 'C:\\w\\app', first: 'fix the login', at: 1_000 }, { id: 'b', cwd: 'C:\\w', first: '', at: 2_000 }], 61_000, [])
  expect(chats).toHaveLength(1)
  expect(chats[0]?.folder).toBe('C:\\w\\app')
})

function cmdcLists(on: On): string[][] {
  const runs: string[][] = []
  onDisk(on, {
    '.commandcode\\config.json': JSON.stringify({ model: 'subquadratic/subq-savant-1.4:free', reasoningEffort: { 'subquadratic/subq-savant-1.4:free': 'max' } }),
  })
  return runs
}

test('CommandCode: /effort knows the levels of its model, /model picks another', async ($, on) => {
  cmdcLists(on)
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply, {
    store: { lineup: ['commandcode'] },
    run: argv => {
      if (argv.includes('--list-models')) return { exitCode: 0, stdout: MODELS }
      if (argv.includes('council-probe')) return { exitCode: 1, stdout: '', stderr: 'Unknown effort "council-probe". Supported: low, high, max.' }
      return undefined
    },
  })
  await $.session.start(START)
  const ui = await $.ui.mount(paneAt(60, 40))
  await ui.input({ key: 'say-all', text: '/effort medium' })
  await settle(clock, 3)
  expect(await shown(ui)).toContain('effort is max; /effort low|high|max|default')
  await ui.input({ key: 'say-all', text: '/effort low' })
  await settle(clock, 3)
  await ui.input({ key: 'say-all', text: '/model moonshotai/kimi-k3' })
  await settle(clock, 3)
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const argv = spawned[0] ?? []
  expect(argv[argv.indexOf('--model') + 1]).toBe('moonshotai/kimi-k3')
  expect(argv[argv.indexOf('--effort') + 1]).toBe('low')
  await ui.unmount()
})

test("what 0.8 left behind, with two agents in every record, still draws and gains a third", async ($, on) => {
  const shaped = (shape: string, value: unknown) => ({ shape, value })
  const two: Record<string, unknown> = {
    threads: shaped('threads-1', { gpt: 't-1', gemini: null }),
    totals: shaped('totals-1', { gpt: { tokensIn: 5, tokensOut: 5, runs: 1 }, gemini: { tokensIn: 0, tokensOut: 0, runs: 0 } }),
    laneChats: shaped('lanechats-1', { gpt: [], gemini: [] }),
    personal: { gpt: null, gemini: null },
    intro: { gpt: true, gemini: false },
    scroll: { gpt: 0, gemini: 0 },
    unseen: { gpt: 1, gemini: 0 },
    usage: { gpt: null, gemini: null },
    settings: shaped('settings-1', { gpt: { effort: 'high', model: null }, gemini: { effort: null, model: null } }),
    chats: shaped('chats-1', { gpt: [{ id: 'm1', from: 'person', text: 'kept from before', status: 'done', actions: [], live: '', at: 1, ms: 0, tokens: 0 }], gemini: [] }),
  }
  on('state.get', async (_, e, next) => {
    const r = await next(e)
    const key = (e as unknown as { key?: string; ref?: { key?: string } }).key ?? (e as unknown as { ref?: { key?: string } }).ref?.key ?? ''
    const read = r as unknown as { value?: { value?: unknown } }
    return key in two && read.value?.value === undefined ? ({ value: { ...read.value, value: two[key] } } as never) : r
  })
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply, { store: ALL })
  await $.session.start(START)
  const ui = await $.ui.mount(paneAt(60, 44))
  expect(await shown(ui)).toContain('kept from before')
  await ui.input({ key: 'say-all', text: 'hello' })
  await settle(clock)
  expect(spawned).toHaveLength(3)
  expect(spawned.find(a => !isCmdc(a) && !isAgy(a))).toContain('t-1')
  expect(await shown(ui)).toContain('cmdc says hi')
  await ui.unmount()
})

test('desktop: the picker, then one thread with three colours of reply', async ($, on) => {
  on('session.surfaces', () => ({ value: ['desktop'] as const }))
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply)
  await $.session.start({ cwd: 'C:\\proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ ...RUN, command: 'council', args: '' })
  const ui = await $.ui.mount({ ...paneAt(80, 40), surface: 'desktop' } as never)
  expect(await shown(ui)).toContain("Who's in?")
  await ui.press({ key: 'tick-commandcode' })
  await settle(clock, 1)
  await ui.press({ key: 'lineup-open' })
  await settle(clock, 2)
  await ui.input({ key: 'say-all', text: 'hello' })
  await settle(clock)
  expect(spawned).toHaveLength(3)
  const all = await shown(ui)
  expect(all).toContain('cmdc says hi')
  // With All there is no telling whose auto it would be.
  expect(await ui.find({ key: 'auto-commandcode' })).toBeUndefined()
  await ui.press({ key: 'to-commandcode' })
  expect(await ui.find({ key: 'auto-commandcode' })).toBeDefined()
  await ui.unmount()
})

test('/pass names who gets it, and /debate two who are in', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply, { store: ALL })
  await $.session.start(START)
  const ui = await $.ui.mount(paneAt(60, 44))
  await ui.press({ key: 'to-gpt' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  await ui.input({ key: 'say-all', text: '/pass commandcode is that right?' })
  await settle(clock)
  expect(spawned).toHaveLength(2)
  expect(isCmdc(spawned[1] ?? [])).toBe(true)
  await ui.input({ key: 'say-all', text: '/debate 1 gemini commandcode tabs or spaces' })
  await settle(clock, 40)
  expect(spawned.slice(2).some(a => !isCmdc(a) && !isAgy(a))).toBe(false)
  expect(spawned.slice(2).length).toBeGreaterThanOrEqual(2)
  await ui.unmount()
})
