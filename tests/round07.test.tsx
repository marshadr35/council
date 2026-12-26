import { expect, test } from 'claude-code/testing'

import { buildArgv, commitFolder, isNothing, maskDiff, ownTurns } from '../hooks/parse'
import { CODEX_ASK, codexSays, engine, paneAt, settle, stdins, toasts } from './kit'

const REAL = paneAt(46, 37)
const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const
const turn = (role: 'user' | 'assistant', text: string): unknown => ({ role, text, toolUses: [] })
const SUMMARY = 'This session is being continued from a previous conversation that ran out of context. SECRETPLAN'

test("Claude Code's own rows are not the person's messages", () => {
  const rows = [
    { role: 'user' as const, text: SUMMARY },
    { role: 'user' as const, text: '<command-name>/model</command-name>\n<command-message>model</command-message>' },
    { role: 'user' as const, text: '<local-command-stdout>Set model</local-command-stdout>' },
    { role: 'user' as const, text: '<task-notification>done</task-notification>' },
    { role: 'user' as const, text: 'The person shared GPT\'s reply from the Council pane (asked: "x"):\n\ny' },
    { role: 'user' as const, text: '[Request interrupted by user]' },
    { role: 'user' as const, text: 'real one<system-reminder>hidden note</system-reminder>' },
    { role: 'user' as const, text: '<div> is this html right?' },
    { role: 'assistant' as const, text: 'yes' },
  ]
  expect(ownTurns(rows).map(t => t.text)).toEqual(['real one', '<div> is this html right?', 'yes'])
})

test('+ context and check leave out the summary and commands', async ($, on) => {
  const spawned: string[][] = []
  const messages = [turn('user', SUMMARY), turn('user', '<command-name>/effort</command-name>'), turn('assistant', 'Use 250 ms.')]
  on('session.messages', () => ({ value: [...messages] as never }))
  const clock = engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'check' })
  await settle(clock)
  expect(stdins[0]).toContain('Use 250 ms.')
  expect(stdins[0]).not.toContain('SECRETPLAN')
  expect(stdins[0]).not.toContain('command-name')
  expect(stdins[0]).not.toContain('My question:')
  await ui.press({ key: 'ctx' })
  await ui.input({ key: 'say-all', text: 'and this' })
  await settle(clock)
  expect(stdins[1]).not.toContain('SECRETPLAN')
  expect(stdins[1]).not.toContain('command-name')
  await ui.unmount()
})

test('a second press while one is going sends nothing twice', async ($, on) => {
  const spawned: string[][] = []
  let appended = 0
  on('ui.log', () => ({ value: undefined as never }))
  on('session.messages', () => ({ value: [turn('user', 'q'), turn('assistant', 'a')] as never }))
  on('session.append', (_, e, next) => {
    appended += 1
    return next(e)
  })
  const clock = engine(on, spawned, () => CODEX_ASK, { slow: () => 1_000 })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'check' })
  await ui.press({ key: 'check' })
  await settle(clock, 30)
  expect(spawned.length).toBe(1)
  const share = (await ui.findAll({ type: 'Button' })).find(b => b.key?.startsWith('claude-'))?.key ?? 'none'
  await Promise.all([ui.press({ key: share }), ui.press({ key: share }).catch(() => undefined)])
  await settle(clock)
  expect(appended).toBe(1)
  await ui.unmount()
})

test('a reload leaves the field empty', async ($, on) => {
  const spawned: string[][] = []
  engine(on, spawned, () => CODEX_ASK)
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.input({ key: 'say-all', text: '/deb', kind: 'change' })
  await ui.press({ key: 'menu-debate' })
  expect((await ui.find({ type: 'Input', key: 'say-all' }))?.props.value).toBe('/debate ')
  await ui.unmount()
  await $.session.start(START)
  const again = await $.ui.mount(REAL)
  expect((await again.find({ type: 'Input', key: 'say-all' }))?.props.value).toBe('')
  await again.unmount()
})

test('a slow list does not take the cursor from someone typing', async ($, on) => {
  const spawned: string[][] = []
  const focused: string[] = []
  const box: { clock: ReturnType<typeof engine> | null } = { clock: null }
  on('ui.focus', { plugin: '*' }, (_, e) => {
    focused.push(e.element ?? '')
    return {}
  })
  box.clock = engine(on, spawned, () => CODEX_ASK, {
    run: async argv => {
      if (!argv.includes('-e')) return undefined
      await box.clock?.sleep(500)
      const result = { data: [{ id: 'gpt-x', displayName: 'GPT-X', description: '', hidden: false, isDefault: true, supportedReasoningEfforts: [] }] }
      return { exitCode: 0, stdout: `${JSON.stringify({ ok: true, result })}\n` }
    },
  })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'model-gpt' })
  await ui.input({ key: 'say-all', text: 'half a thought', kind: 'change' })
  await settle(box.clock)
  expect(await ui.find({ type: 'Button', key: 'pick-gpt-gpt-x' })).toBeDefined()
  expect(focused.filter(k => k.startsWith('pick-'))).toEqual([])
  await ui.unmount()
})

test('a picture goes to Codex as an attachment and to agy as a file to open', () => {
  const path = 'C:\\data\\shots\\a.png'
  const codex = buildArgv(['codex'], { guest: 'gpt', mode: 'ask', prompt: 'p', threadId: 't-1', schemaPath: null, effort: null, image: path })
  expect(codex.argv).toContain(`--image=${path}`)
  expect(codex.argv.slice(-2)).toEqual(['t-1', '-'])
  const agy = buildArgv(['agy.exe'], { guest: 'gemini', mode: 'ask', prompt: 'p', threadId: null, schemaPath: null, effort: null, image: path })
  expect(agy.argv[2]).toContain(path)
  expect(agy.argv[agy.argv.indexOf('--add-dir') + 1]).toBe('C:\\data\\shots')
})

test('+ screenshot takes the clipboard picture for one message', async ($, on) => {
  const spawned: string[][] = []
  let hasPicture = false
  const clock = engine(on, spawned, () => CODEX_ASK, {
    run: argv => (argv[0] === 'powershell.exe' ? { exitCode: hasPicture ? 0 : 2, stdout: '' } : undefined),
  })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.press({ key: 'to-gpt' })
  await ui.press({ key: 'shot' })
  await settle(clock)
  expect(toasts.some(t => /no picture/i.test(t))).toBe(true)
  hasPicture = true
  await ui.press({ key: 'shot' })
  await settle(clock)
  expect((await ui.find({ type: 'Button', key: 'shot' }))?.text).toMatch(/✓ screenshot/)
  await ui.input({ key: 'say-all', text: 'how does this look?' })
  await settle(clock)
  expect(spawned[0]?.some(a => /^--image=.*shots.*\.png$/.test(a))).toBe(true)
  expect(await ui.find({ type: 'Text', text: '⎿ + screenshot' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'shot' }))?.text).toMatch(/\+ screenshot/)
  await ui.input({ key: 'say-all', text: 'thanks' })
  await settle(clock)
  expect(spawned[1]?.some(a => a.startsWith('--image='))).toBe(false)
  await ui.unmount()
})

test('what a second opinion reads: the right folder, secrets hidden, silence understood', () => {
  expect(commitFolder('git add -A && git commit -m "x"', 'C:\\proj')).toBe('C:\\proj')
  expect(commitFolder('cd /c/work/app && git commit -m x', 'C:\\proj')).toBe('C:/work/app')
  expect(commitFolder('git -C "C:/a b" commit -m x', 'C:\\proj')).toBe('C:/a b')
  expect(commitFolder('git log --grep commit', 'C:\\proj')).toBeNull()
  const masked = maskDiff('+API_KEY=hunter2\n-password: swordfish\n+const a = 1')
  expect(masked).not.toContain('hunter2')
  expect(masked).not.toContain('swordfish')
  expect(masked).toContain('+const a = 1')
  expect(isNothing('NOTHING')).toBe(true)
  expect(isNothing(' Nothing.\n')).toBe(true)
  expect(isNothing('Nothing guards the null case in a.ts')).toBe(false)
})

const gitRuns = (argv: readonly string[]): { exitCode: number; stdout: string } | undefined => {
  if (argv[0] !== 'git') return undefined
  if (argv.includes('log')) return { exitCode: 0, stdout: 'abc1234 2\n' }
  return { exitCode: 0, stdout: 'commit abc1234\n+API_KEY=hunter2\n+const total = items[items.length]\n' }
}

test('/watch is off until asked, then speaks only when it finds something', async ($, on) => {
  const spawned: string[][] = []
  let answer = 'NOTHING'
  on('tool.run', () => ({ result: '[main abc1234] x' }) as never)
  const clock = engine(on, spawned, () => codexSays(answer), { run: gitRuns })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  const commit = async (): Promise<void> => {
    await $.tool.call({ tool: 'Bash', command: 'git commit -m x' } as never)
    await settle(clock)
  }
  await commit()
  expect(spawned.length).toBe(0)
  await ui.input({ key: 'say-all', text: '/watch' })
  await settle(clock)
  expect(await ui.find({ type: 'Text', text: /second opinion is on/i })).toBeDefined()
  await commit()
  expect(spawned.length).toBe(1)
  expect(stdins[0]).toContain('items[items.length]')
  expect(stdins[0]).not.toContain('hunter2')
  expect(toasts.some(t => /found/i.test(t))).toBe(false)
  // The same commit is not read twice.
  await commit()
  expect(spawned.length).toBe(1)
  await ui.unmount()
})

test('/watch puts a finding in the lane, ready for → Claude', async ($, on) => {
  const spawned: string[][] = []
  on('tool.run', () => ({ result: 'ok' }) as never)
  const clock = engine(on, spawned, () => codexSays('items[items.length] is past the end.'), { run: gitRuns })
  await $.session.start(START)
  const ui = await $.ui.mount(REAL)
  await ui.input({ key: 'say-all', text: '/watch' })
  await settle(clock)
  await $.tool.call({ tool: 'Bash', command: 'git commit -m x' } as never)
  await settle(clock)
  expect(toasts.some(t => /GPT found something in abc1234/.test(t))).toBe(true)
  expect(await ui.find({ type: 'Markdown', text: /past the end/ })).toBeDefined()
  expect((await ui.findAll({ type: 'Button' })).some(b => b.key?.startsWith('claude-'))).toBe(true)
  await ui.unmount()
})
