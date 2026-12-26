// The terminal pane for GPT + Gemini is the person's and must not change: each state here is drawn
// and compared with what 0.8.0 drew (golden08.ts, made by running this file against 0.8.0).

import { expect, test } from 'claude-code/testing'

import { GOLDEN } from './golden08'
import { AGY, codexSays, engine, isAgy, paneAt, settle } from './kit'

declare const console: { log: (line: string) => void }

const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const

/** Ids carry the real clock and a counter: numbered by first appearance instead. */
function steady(tree: unknown): string {
  const seen = new Map<string, string>()
  return JSON.stringify(tree).replace(/"handle":\d+/g, `"handle":0`).replace(/\b(reply|msg|rt\d+|helper)-[a-z0-9]{6,}-\d+/g, id => {
    if (!seen.has(id)) seen.set(id, `id${seen.size + 1}`)
    return seen.get(id) ?? id
  })
}
function hash(s: string): string {
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = (Math.imul(b, 33) + c) >>> 0
  }
  return `${s.length}.${a.toString(36)}.${b.toString(36)}`
}

test('GPT + Gemini in the terminal draws exactly as 0.8.0 did', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, argv => (isAgy(argv) ? AGY : codexSays('Looks **fine**.\n\n- one\n- two\n\n```ts\nconst a = 1\n```\n' + 'A longer line of plain text that wraps. '.repeat(12))), {
    slow: argv => (isAgy(argv) && spawned.length <= 2 ? 60_000 : 0),
    run: argv => (argv[1] === 'models' ? { exitCode: 0, stdout: 'gemini-4-neon-low\tGemini 4 Neon (Low)\ngemini-4-neon-high\tGemini 4 Neon (High)\n' } : undefined),
  })
  await $.session.start(START)
  const got: Record<string, string> = {}
  const shot = (name: string, tree: unknown): void => {
    got[name] = hash(steady(tree))
  }
  const ui = await $.ui.mount(paneAt(46, 37))
  shot('empty', await ui.drawn())
  await ui.input({ key: 'say-all', text: 'is this right?' })
  await clock.advance(200)
  shot('one-running', await ui.drawn())
  await clock.advance(61_000)
  await settle(clock)
  shot('both-done', await ui.drawn())
  await ui.press({ key: 'to-gpt' })
  shot('to-gpt', await ui.drawn())
  await ui.input({ key: 'say-all', text: '/', kind: 'change' })
  shot('menu', await ui.drawn())
  await ui.input({ key: 'say-all', text: '', kind: 'change' })
  await ui.press({ key: 'to-gemini' })
  await ui.press({ key: 'model-gemini' })
  await settle(clock)
  shot('picker', await ui.drawn())
  await ui.press({ key: 'cancel-gemini' })
  await ui.press({ key: 'to-both' })
  await ui.press({ key: 'tab-work' })
  shot('work', await ui.drawn())
  await ui.press({ key: 'tab-talk' })
  await ui.unmount()
  const wide = await $.ui.mount(paneAt(120, 30, 'inline'))
  shot('wide', await wide.drawn())
  await wide.unmount()
  const small = await $.ui.mount(paneAt(36, 20))
  shot('small', await small.drawn())
  await small.unmount()
  console.log(`GOLD>${JSON.stringify(got)}`)
  if (Object.keys(GOLDEN).length > 0) expect(got).toEqual(GOLDEN)
})
