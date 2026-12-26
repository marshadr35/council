import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { OPENING_WIDTH } from '../hooks/opening'
import { lineupKey, lineupName, parseLineup } from '../hooks/lineup'
import { cmdcReader, helloPid, isCmdcNoise, parseJsonLine } from '../hooks/parse'
import { AGY, CMDC_RUN, CODEX_ASK, RUN, cmdcSays, engine, folders, isAgy, isCmdc, paneAt, settle, stdins } from './kit'

/** Everything drawn, as text to look in. */
const shown = async (ui: { drawn(): Promise<unknown> }): Promise<string> => JSON.stringify(await ui.drawn())
const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const
const REAL = paneAt(46, 37)
const reply = (argv: readonly string[]): string => (isCmdc(argv) ? cmdcSays('done here') : isAgy(argv) ? AGY : CODEX_ASK)

/** The terminal, with the close and the focus moves answered. */
function terminal(on: On): { closed: number } {
  const seen = { closed: 0 }
  on('session.surfaces', () => ({ value: ['terminal'] as const }))
  on('ui.close', () => {
    seen.closed += 1
    return { value: undefined as never }
  })
  return seen
}

test('the words after /council', () => {
  const open = (members: string[]) => ({ kind: 'open', members })
  expect(parseLineup('triminal')).toEqual(open(['gpt', 'gemini']))
  expect(parseLineup('quadriminal')).toEqual(open(['gpt', 'gemini', 'commandcode']))
  expect(parseLineup('quad')).toEqual(open(['gpt', 'gemini', 'commandcode']))
  expect(parseLineup('Triminal CommandCode and GPT')).toEqual(open(['gpt', 'commandcode']))
  expect(parseLineup('biminal cmdc')).toEqual(open(['commandcode']))
  expect(parseLineup('gemini')).toEqual(open(['gemini']))
  expect(parseLineup('')).toEqual({ kind: 'pick', ticked: null })
  expect(parseLineup('biminal')).toEqual({ kind: 'pick', ticked: [] })
  expect(parseLineup('work')).toEqual({ kind: 'tab', tab: 'work' })
  expect(parseLineup('triminal gpt').kind).toBe('wrong')
  expect(parseLineup('llama').kind).toBe('wrong')
  expect([1, 2, 3].map(lineupName)).toEqual(['biminal', 'triminal', 'quadriminal'])
})

test('a recorded CommandCode run reads as chat, actions, tokens and an answer', () => {
  const read = cmdcReader()
  const lines = CMDC_RUN.split('\n')
  expect(lines.filter(isCmdcNoise)).toHaveLength(1)
  expect(helloPid(parseJsonLine(lines[0] ?? '') ?? {})).toBe(22400)
  const events = lines.slice(1).filter(l => !isCmdcNoise(l)).flatMap(l => read(parseJsonLine(l) ?? {}))
  expect(events.find(e => e.kind === 'thread')).toEqual({ kind: 'thread', id: 'd0e7c1b3-0aa8-4e39-b9bb-87eca6f166ae' })
  expect(events.filter(e => e.kind === 'action').map(e => (e.kind === 'action' ? e.phase : ''))).toEqual(['start', 'done', 'start', 'failed'])
  expect(events.find(e => e.kind === 'usage')).toEqual({ kind: 'usage', input: 91504, output: 350 })
  const two = read({ type: 'event', event: { type: 'tool_queued', toolCallId: 'c', toolName: 'read_file', input: { paths: ['C:\\x\\a.py', 'C:\\x\\b.py'] } } })
  expect(two[0]?.kind === 'action' ? two[0].text : '').toMatch(/a\.py and 1 more$/)
  const end = events.at(-1)
  expect(end?.kind === 'result' ? end.text : null).toBe('Wrote 6 to sum.txt, and the node command exited with code 3.')
})

test('/council asks who is in: Space ticks, Enter opens, and all three get a lane', async ($, on) => {
  terminal(on)
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply)
  await $.session.start(START)
  const opened = await $.command.run({ ...RUN, command: 'council', args: '' })
  expect(opened.text).toContain("pick who's in")
  const ui = await $.ui.mount(REAL)
  expect(await shown(ui)).toContain("Who's in?")
  expect(await shown(ui)).toContain('[x] GPT')
  expect(await shown(ui)).toContain('[ ] CommandCode')
  await ui.press({ key: 'tick-commandcode' })
  await settle(clock, 2)
  expect(await shown(ui)).toContain('[x] CommandCode')
  expect(await shown(ui)).toContain('quadriminal')
  await ui.press({ key: 'lineup-open' })
  await settle(clock)
  for (const id of ['gpt', 'gemini', 'commandcode']) expect(await ui.find({ key: `to-${id}` })).toBeDefined()
  await ui.input({ key: 'say-all', text: 'hello all' })
  await settle(clock)
  expect(spawned).toHaveLength(3)
  const cmdc = spawned.find(isCmdc) ?? []
  expect(cmdc).toContain('--plan')
  expect(cmdc).not.toContain('--yolo')
  expect(await shown(ui)).toContain('done here')
  await ui.unmount()
})

test('nobody ticked opens nothing, and one who is not installed cannot be ticked', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply, { missing: 'commandcode' })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'biminal' })
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'tick-commandcode' })
  await ui.press({ key: 'lineup-open' })
  await settle(clock, 3)
  expect(await shown(ui)).toContain("Who's in?")
  expect(await shown(ui)).toContain('not installed here')
  expect(await shown(ui)).toContain('Tick at least one')
  await ui.unmount()
})

test('/council quadriminal without CommandCode opens the other two and says so', async ($, on) => {
  terminal(on)
  engine(on, [], reply, { missing: 'commandcode' })
  await $.session.start(START)
  const r = await $.command.run({ ...RUN, command: 'council', args: 'quadriminal' })
  expect(r.text).toContain('CommandCode is left out')
  expect(r.text).toContain('triminal')
})

test('keys in the picker', () => {
  expect(lineupKey('space', 'tick-gemini')).toBe('gemini')
  expect(lineupKey('return', 'tick-gemini')).toBe('open')
  expect(lineupKey('space', 'lineup-open')).toBeNull()
  expect(lineupKey('return', 'lineup-cancel')).toBeNull()
  expect(lineupKey('down', 'tick-gpt')).toBeNull()
})

test('the opening plays once for the person and a press skips it', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply)
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'triminal' })
  const ui = await $.ui.mount(REAL)
  expect(await ui.find({ key: 'opening-skip' })).toBeDefined()
  await ui.press({ key: 'opening-skip' })
  await settle(clock, 1)
  expect(await ui.find({ key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test('the opening ends by itself, and a pane too narrow for it shows the chats', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply)
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'triminal' })
  const narrow = await $.ui.mount(paneAt(OPENING_WIDTH - 1, 30))
  expect(await narrow.find({ key: 'say-all' })).toBeDefined()
  await narrow.unmount()
  const ui = await $.ui.mount(REAL)
  await settle(clock, 12)
  expect(await ui.find({ key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test("Claude's own question opens the chats, with no picker and no opening", async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply)
  await $.session.start(START)
  const asked = $.tool.call({ tool: 'mcp__council__ask', guest: 'gemini', question: 'ok?' } as never)
  await settle(clock)
  await asked
  const ui = await $.ui.mount(REAL)
  expect(await ui.find({ key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test('the line-up is remembered, and an agent still replying cannot be left out', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply, { slow: () => 5_000, store: { lineup: ['gemini', 'commandcode', 'nobody'] } })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  expect(await ui.find({ key: 'to-commandcode' })).toBeDefined()
  expect(await ui.find({ key: 'to-gpt' })).toBeUndefined()
  await ui.press({ key: 'to-gemini' })
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock, 3)
  const r = await $.command.run({ ...RUN, command: 'council', args: 'biminal gpt' })
  expect(r.text).toContain('Gemini is still replying')
  await settle(clock, 60)
  await ui.unmount()
})

test("a CommandCode chat goes on in the folder it began in", async ($, on) => {
  terminal(on)
  let cwd = 'C:\\proj'
  on('session.cwd', () => ({ value: cwd }))
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply, { store: { lineup: ['commandcode'] } })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.input({ key: 'say-all', text: 'one' })
  await settle(clock)
  cwd = 'C:\\proj\\deeper'
  await ui.input({ key: 'say-all', text: 'two' })
  await settle(clock)
  expect(spawned[1]).toContain('--resume')
  expect(folders).toEqual(['C:\\proj', 'C:\\proj'])
  expect(stdins).toHaveLength(2)
  await ui.unmount()
})
