// Finding, starting, stopping and reading the CLIs: on Windows, macOS and Linux, and the agents past the first three.

import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { FIND_SCRIPT, copilotReader, killArgv, museReader, opencodeReader, otherArgv, parseFind, parseOtherModels, parseWhere, qwenReader, samePath, shimTarget, shotArgv, shotTrouble, under, whereArgv, withHello } from '../hooks/clis'
import type { OtherRequest } from '../hooks/clis'
import { parseLineup, seated } from '../hooks/lineup'
import { PID_HELLO, guestNamed, helloPid, parseJsonLine } from '../hooks/parse'
import type { GuestEvent, OtherId } from '../hooks/parse'
import { AGY, CODEX_ASK, RUN, cmdcSays, engine, envs, folders, isAgy, isCmdc, paneAt, ran, settle, stdins, toasts } from './kit'

const START = { cwd: 'C:\\proj', surface: 'terminal', isInteractive: true } as const
const REAL = paneAt(46, 37)
const shown = async (ui: { drawn(): Promise<unknown> }): Promise<string> => JSON.stringify(await ui.drawn())
const read = (reader: (o: Record<string, unknown>) => GuestEvent[], lines: readonly string[]): GuestEvent[] => lines.flatMap(l => reader(parseJsonLine(l) ?? {}))

// ---------------------------------------------------------------- recorded output

/** opencode 2.5.1, 2026-12-26: read a file and was asked to write one in plan mode. Trimmed; the folder is C:\x. */
const OPENCODE = [
  '{"type":"step_start","sessionID":"ses_d4e857","part":{"type":"step-start"}}',
  '{"type":"tool_use","sessionID":"ses_d4e857","part":{"type":"tool","tool":"read","state":{"status":"completed","input":{"path":"C:\\\\x\\\\oc\\\\note.txt"},"output":"1: heron"}}}',
  '{"type":"tool_use","sessionID":"ses_d4e857","part":{"type":"tool","tool":"glob","state":{"status":"completed","input":{"path":"C:\\\\x\\\\oc","pattern":"**/*"}}}}',
  '{"type":"step_finish","sessionID":"ses_d4e857","part":{"type":"step-finish","reason":"tool-calls","cost":0,"tokens":{"input":6127,"output":148,"reasoning":81,"cache":{"read":768,"write":0}}}}',
  '{"type":"text","sessionID":"ses_d4e857","part":{"type":"text","text":"The code word in note.txt is **heron**."}}',
  '{"type":"step_finish","sessionID":"ses_d4e857","part":{"type":"step-finish","reason":"stop","cost":0,"tokens":{"input":577,"output":50,"reasoning":1,"cache":{"read":6656,"write":0}}}}',
]

/** kilo 7.3.45 in ask mode, told by a pretend model to write a file; and signed out. */
const KILO = [
  '{"type":"tool_use","sessionID":"ses_k","part":{"type":"tool","tool":"write_file","state":{"status":"error","input":{"filePath":"C:/x/kilo/made.txt","content":"hi"},"error":"Model tried to call unavailable tool"}}}',
  '{"type":"text","sessionID":"ses_k","part":{"type":"text","text":"All done."}}',
]
const KILO_OUT = '{"type":"error","sessionID":"ses_k","error":{"name":"APIError","data":{"message":"Your authentication token is invalid. Please sign in again.","statusCode":401}}}'

/** qwen 0.27.3 in plan mode with a pretend model that asked for a write. */
const QWEN = [
  '{"type":"system","subtype":"init","session_id":"ed28","tools":["read_file"]}',
  '{"type":"stream_event","session_id":"ed28","parent_tool_use_id":null,"event":{"type":"message_start","message":{"id":"8b"}}}',
  '{"type":"assistant","session_id":"ed28","parent_tool_use_id":null,"message":{"content":[{"type":"tool_use","id":"t1","name":"write_file","input":{"file_path":"C:/x/qwen/made.txt","content":"hi"}}]}}',
  '{"type":"user","session_id":"ed28","parent_tool_use_id":null,"message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","is_error":true,"content":"declined"}]}}',
  '{"type":"stream_event","session_id":"ed28","parent_tool_use_id":null,"event":{"type":"message_start","message":{"id":"5b"}}}',
  '{"type":"stream_event","session_id":"ed28","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"All "}}}',
  '{"type":"stream_event","session_id":"ed28","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"done."}}}',
  '{"type":"assistant","session_id":"ed28","parent_tool_use_id":null,"message":{"content":[{"type":"text","text":"All done."}]}}',
  '{"type":"result","subtype":"success","session_id":"ed28","is_error":false,"result":"All done.","usage":{"input_tokens":240,"output_tokens":18}}',
]

/** muse, from a published recording of the real program (github.com/meawoppl/rust-code-agent-sdks), trimmed. */
const MUSE = [
  '{"stream":{"kind":"session","id":"01a05e99"},"payload_type":"run.model.configured","payload":{"display_label":"muse-spark-1.2"}}',
  '{"stream":{"kind":"session","id":"01a05e99"},"payload_type":"tool.result","payload":{"correlation_facts":{"outcome":"success","tool_name":"read_file"},"text":"Read text file `probe.txt`.\\n1|hello"}}',
  '{"stream":{"kind":"session","id":"01a05e99"},"payload_type":"run.output.delta","payload":{"text":"Byte count:"}}',
  '{"stream":{"kind":"session","id":"01a05e99"},"payload_type":"run.output.delta","payload":{"text":" 5"}}',
  '{"stream":{"kind":"run","id":"1a2c"},"payload_type":"run.usage","payload":{"models":[{"input_tokens":900,"output_tokens":12}]}}',
  '{"stream":{"kind":"session","id":"01a05e99"},"payload_type":"run.terminal.completed","payload":{"terminal":"completed","text":"Byte count: 5"}}',
]

/** copilot, from the same recordings: one read, one write refused. */
const COPILOT = [
  '{"type":"tool.execution_start","data":{"toolCallId":"v","toolName":"view","arguments":{"path":"/work/harborline/README.md"}}}',
  '{"type":"tool.execution_start","data":{"toolCallId":"c","toolName":"create","arguments":{"path":"/work/harborline/notes.txt","file_text":"hi"}}}',
  '{"type":"tool.execution_complete","data":{"toolCallId":"v","success":true}}',
  '{"type":"tool.execution_complete","data":{"toolCallId":"c","success":false,"error":{"code":"denied"}}}',
  '{"type":"assistant.message_delta","data":{"messageId":"m2","deltaContent":"The file was not created."}}',
  '{"type":"assistant.message","data":{"messageId":"m2","content":"The file was not created."}}',
  '{"type":"session.usage_checkpoint","data":{"accountingSnapshot":{"tokenDetails":{"input":{"tokenCount":23},"cache_read":{"tokenCount":32582},"cache_write":{"tokenCount":17841},"output":{"tokenCount":497}}}}}',
  '{"type":"result","sessionId":"s-1","exitCode":0}',
]

test('each recorded run reads as its chat, what it did, its tokens and its answer', () => {
  const actions = (events: readonly GuestEvent[]): string[] => events.flatMap(e => (e.kind === 'action' ? [`${e.phase} ${e.text}`] : []))
  const oc = read(opencodeReader(), OPENCODE)
  expect(oc.filter(e => e.kind === 'thread')).toEqual([{ kind: 'thread', id: 'ses_d4e857' }])
  expect(actions(oc)).toEqual(['done read …/oc/note.txt', 'done looked for **/*'])
  expect(oc.filter(e => e.kind === 'usage')).toEqual([
    { kind: 'usage', input: 6895, output: 229 },
    { kind: 'usage', input: 7233, output: 51 },
  ])
  expect(oc.find(e => e.kind === 'say')).toEqual({ kind: 'say', text: 'The code word in note.txt is **heron**.' })
  expect(actions(read(opencodeReader(), KILO))).toEqual(['failed wrote …/kilo/made.txt'])
  expect(read(opencodeReader(), [KILO_OUT]).at(-1)).toEqual({ kind: 'error', text: 'Your authentication token is invalid. Please sign in again.' })

  const qw = read(qwenReader(), QWEN)
  expect(actions(qw)).toEqual(['start wrote …/qwen/made.txt', 'failed wrote …/qwen/made.txt'])
  expect(qw.filter(e => e.kind === 'delta')).toEqual([
    { kind: 'delta', key: 'm2', text: 'All ' },
    { kind: 'delta', key: 'm2', text: 'done.' },
  ])
  expect(qw.at(-1)).toEqual({ kind: 'result', text: 'All done.', structured: undefined })
  expect(read(qwenReader(), ['{"type":"result","subtype":"error_during_execution","session_id":"e","is_error":true,"error":{"message":"401 bad key"}}']).at(-1)).toEqual({ kind: 'error', text: '401 bad key' })

  const mu = read(museReader(), MUSE)
  expect(mu.filter(e => e.kind === 'thread')).toEqual([{ kind: 'thread', id: '01a05e99' }])
  expect(actions(mu)).toEqual(['done read probe.txt'])
  expect(mu.find(e => e.kind === 'usage')).toEqual({ kind: 'usage', input: 900, output: 12 })
  expect(mu.at(-1)).toEqual({ kind: 'result', text: 'Byte count: 5', structured: undefined })
  expect(read(museReader(), ['{"payload_type":"run.terminal.failed","payload":{"reason":"not signed in"}}'])).toEqual([{ kind: 'error', text: 'not signed in' }])

  const cp = read(copilotReader(), COPILOT)
  expect(actions(cp)).toEqual(['start read …/harborline/README.md', 'start wrote …/harborline/notes.txt', 'done read …/harborline/README.md', 'failed wrote …/harborline/notes.txt'])
  expect(cp.find(e => e.kind === 'say')).toEqual({ kind: 'say', text: 'The file was not created.' })
  expect(cp.find(e => e.kind === 'usage')).toEqual({ kind: 'usage', input: 50446, output: 497 })
  expect(cp.at(-1)).toEqual({ kind: 'thread', id: 's-1' })
})

// ---------------------------------------------------------------- how each is asked

const ask = (guest: OtherId, more: Partial<OtherRequest> = {}) =>
  otherArgv([guest], { guest, prompt: 'hi there', threadId: null, effort: null, model: null, image: null, addDir: null, promptFile: null, isOpencode1: false, ...more })

test('every one of them is asked read-only, whatever its own settings allow', () => {
  const oc = ask('opencode')
  expect(oc.argv).toEqual(['opencode', 'run', '--format', 'json', '--standalone', '--agent', 'plan'])
  expect(oc.input).toBe('hi there')
  expect(JSON.parse(oc.env.OPENCODE_CONFIG_CONTENT ?? '')).toEqual({ permissions: ['edit', 'shell', 'subagent'].map(action => ({ action, resource: '*', effect: 'deny' })) })
  const old = ask('opencode', { isOpencode1: true })
  expect(old.argv).not.toContain('--standalone')
  expect(JSON.parse(old.env.OPENCODE_CONFIG_CONTENT ?? '')).toEqual({ permission: { edit: 'deny', bash: 'deny', task: 'deny' } })
  const kilo = ask('kilo')
  expect(kilo.argv).toEqual(['kilo', 'run', '--format', 'json', '--agent', 'ask'])
  expect(JSON.parse(kilo.env.KILO_CONFIG_CONTENT ?? '')).toEqual({ permission: { edit: 'deny', bash: 'deny', task: 'deny' } })
  const qwen = ask('qwen').argv.join(' ')
  expect(qwen).toContain('--approval-mode plan')
  for (const t of ['write_file', 'edit', 'notebook_edit', 'run_shell_command']) expect(qwen).toContain(`--exclude-tools ${t}`)
  expect(ask('muse').argv).toEqual(['muse', 'exec', '--json', '--disable-write', '--disable-shell', '--disable-request-user-input', 'hi there'])
  const cop = ask('copilot').argv
  for (const f of ['--available-tools=view,grep,glob', '--deny-tool=write', '--deny-tool=shell', '--no-ask-user']) expect(cop).toContain(f)
  expect(cop.slice(-2)).toEqual(['-p', 'hi there'])
  for (const id of ['opencode', 'kilo', 'qwen', 'muse', 'copilot'] as const) expect(ask(id).argv.join(' ')).not.toMatch(/yolo|allow-all|dangerously|--auto\b|trust-workspace/)
})

test('a chat goes on, on the model and effort chosen, with a picture or a long prompt', () => {
  const more = { threadId: 'T1', model: 'm/x', effort: 'high', image: '/d/shots/a.png' }
  expect(ask('opencode', more).argv.slice(-6)).toEqual(['--session', 'T1', '--model', 'm/x', '--file', '/d/shots/a.png'])
  expect(ask('qwen', more).argv.slice(-6)).toEqual(['--resume', 'T1', '--model', 'm/x', '--add-dir', '/d/shots'])
  expect(ask('qwen', more).input).toContain('/d/shots/a.png')
  expect(ask('muse', { ...more, promptFile: '/d/p.md' }).argv.slice(-10)).toEqual(['--session-id', 'T1', '--model', 'm/x', '--reasoning-effort', 'high', '--image', '/d/shots/a.png', '--prompt-file', '/d/p.md'])
  const cop = ask('copilot', { ...more, promptFile: '/d/p.md' }).argv
  for (const f of ['--resume=T1', '--model=m/x', '--effort=high', '--add-dir=/d', '--attachment']) expect(cop).toContain(f)
  expect(cop.at(-1)).toContain('/d/p.md')
})

test('model lists: the free ones first', () => {
  expect(parseOtherModels('opencode/big-pickle\nopencode/deepseek-v4.1-flash-free\nLoading…\nkilo/x-ai/grok-code:free\n').map(m => `${m.id} · ${m.detail}`)).toEqual([
    'opencode/deepseek-v4.1-flash-free · free · opencode',
    'kilo/x-ai/grok-code:free · free · kilo',
    'opencode/big-pickle · opencode',
  ])
})

// ---------------------------------------------------------------- Windows, macOS, Linux

const NPM = 'C:\\Roaming\\npm'
const NODE_SHIM = (js: string): string =>
  `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\${js}" %*\r\n`
const EXE_SHIM = '@ECHO off\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@opencode\\cli\\bin\\opencode.exe"   %*\r\n'

test('Windows: a launcher is read for what it starts, so nothing runs through a shell', () => {
  expect(shimTarget(NODE_SHIM('@kilocode\\cli\\bin\\kilo'), `${NPM}\\kilo.cmd`)).toEqual({ argv: ['node', `${NPM}\\node_modules\\@kilocode\\cli\\bin\\kilo`] })
  expect(shimTarget(EXE_SHIM, `${NPM}\\opencode.cmd`)).toEqual({ argv: [`${NPM}\\node_modules\\@opencode\\cli\\bin\\opencode.exe`] })
  expect(shimTarget('@echo off\r\ncall "C:\\q\\bin\\qwen.cmd" %*\r\n', 'C:\\l\\qwen.cmd')).toEqual({ call: 'C:\\q\\bin\\qwen.cmd' })
  const own = '@echo off\r\nsetlocal\r\nset "ROOT=%~dp0.."\r\nset "QWEN=%ROOT%\\bin\\qwen.cmd"\r\n"%ROOT%\\node\\node.exe" "%ROOT%\\lib\\cli-entry.js" %*\r\nexit /b %ERRORLEVEL%\r\n'
  expect(shimTarget(own, 'C:\\q\\bin\\qwen.cmd')).toEqual({ argv: ['C:\\q\\node\\node.exe', 'C:\\q\\lib\\cli-entry.js'] })
  const pnpm = '@SETLOCAL\r\n@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\..\\g\\muse.js" %*\r\n) ELSE (\r\n  @SET PATHEXT=%PATHEXT:;.JS;=;%\r\n  node  "%~dp0\\..\\g\\muse.js" %*\r\n)\r\n'
  expect(shimTarget(pnpm, 'C:\\pnpm\\bin\\muse.cmd')).toEqual({ argv: ['node', 'C:\\pnpm\\g\\muse.js'] })
  expect(shimTarget('@echo off\r\necho hi\r\n', 'C:\\a\\b.cmd')).toBeNull()
  expect(shimTarget('"%SOMEWHERE%\\x.exe" %*', 'C:\\a\\b.cmd')).toBeNull()
})

test('Windows: only the PATH is searched, never the folder Claude is in', () => {
  expect(whereArgv(['node', 'kilo'])).toEqual(['where', '$PATH:node', '$PATH:kilo'])
  const out = `C:\\nodejs\\node.exe\r\nC:\\other\\node.exe\r\n${NPM}\\kilo\r\n${NPM}\\kilo.cmd\r\nINFO: Could not find "$PATH:muse".\r\n`
  expect([...parseWhere(out, ['node', 'kilo', 'muse'])]).toEqual([
    ['node', 'C:\\nodejs\\node.exe'],
    ['kilo', `${NPM}\\kilo.cmd`],
  ])
})

test('macOS and Linux: names to files, the PATH they were found on, paths written their way', () => {
  const got = parseFind('PATH /usr/bin:/Users/me/My Apps/bin\ncodex /opt/homebrew/bin/codex\nqwen /Users/me/My Apps/bin/qwen\nmuse muse\n', ['codex', 'qwen', 'muse'])
  expect(got.path).toBe('/usr/bin:/Users/me/My Apps/bin')
  expect([...got.found]).toEqual([
    ['codex', '/opt/homebrew/bin/codex'],
    ['qwen', '/Users/me/My Apps/bin/qwen'],
  ])
  expect(FIND_SCRIPT).toContain('/opt/homebrew/bin')
  expect(under('/home/me/', '.codex', 'config.toml')).toBe('/home/me/.codex/config.toml')
  expect(under('C:\\Users\\me', '.codex', 'config.toml')).toBe('C:\\Users\\me\\.codex\\config.toml')
  expect(samePath('C:\\Proj\\', 'c:/proj')).toBe(true)
  expect(samePath('/home/me/Proj', '/home/me/proj')).toBe(false)
  expect(samePath('/home/me/proj/', '/home/me//proj')).toBe(true)
  expect(samePath('/', '/')).toBe(true)
})

test('Stop reaches everything a run started, on each system', () => {
  expect(withHello(['/opt/codex', 'exec', '-'], null, false).slice(-3)).toEqual(['/opt/codex', 'exec', '-'])
  expect(withHello(['/opt/codex', 'exec'], null, false).slice(0, 2)).toEqual(['/bin/sh', '-c'])
  // Qwen brings a node of its own, which does where there is no other.
  expect(withHello(['C:\\q\\node.exe', 'q.js', 'x'], null, true)).toEqual(['C:\\q\\node.exe', '--import', PID_HELLO, 'q.js', 'x'])
  expect(withHello(['C:\\n\\node.exe', '--import', PID_HELLO, 'c.js'], 'C:\\n\\node.exe', true)).toHaveLength(4)
  const wrapped = withHello(['C:\\o\\opencode.exe', 'run'], 'C:\\n\\node.exe', true)
  expect([wrapped[0], wrapped[1], ...wrapped.slice(3)]).toEqual(['C:\\n\\node.exe', '-e', 'C:\\o\\opencode.exe', 'run'])
  expect(withHello(['C:\\o\\opencode.exe', 'run'], null, true)).toEqual(['C:\\o\\opencode.exe', 'run'])
  expect(helloPid(parseJsonLine('{"type":"council","pid":77}') ?? {})).toBe(77)
  expect(killArgv(77, true)).toEqual(['taskkill', '/PID', '77', '/T', '/F'])
  expect(killArgv(77, false).at(-1)).toBe('77')
})

test('a picture is taken from the clipboard with what each system has', () => {
  expect(shotArgv('windows', 'C:\\d', 'C:\\d\\a.png')[0]).toBe('powershell.exe')
  expect(shotArgv('macos', '/d', '/d/a.png').join(' ')).toContain('osascript')
  expect(shotArgv('linux', '/d', '/d/a.png').join(' ')).toContain('wl-paste')
  expect(shotTrouble('macos', 2)).toContain('Cmd')
  expect(shotTrouble('linux', 3)).toContain('xclip')
})

test('the cursor stays in the field when a reply brings its buttons, unless the person took it elsewhere', async ($, on) => {
  terminal(on)
  const moves: string[] = []
  on('ui.focus', { plugin: '*' }, (_, e) => {
    moves.push(e.element ?? '')
    return {}
  })
  const clock = engine(on, [], reply, { slow: () => 2_000 })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'biminal gemini' })
  const ui = await $.ui.mount({ ...REAL, props: { ...REAL.props, isFocused: true } })
  await settle(clock, 14)
  const put = (element: string): Promise<unknown> => $.ui.focus({ component: 'Pane', requestId: 'council', plugin: 'council', element, origin: { kind: 'person' } })
  const land = async (text: string, meanwhile?: () => Promise<unknown>): Promise<string[]> => {
    await ui.input({ key: 'say-all', text })
    await settle(clock, 5)
    await meanwhile?.()
    moves.length = 0
    await settle(clock, 30)
    await shown(ui)
    await settle(clock, 5)
    return [...moves]
  }
  await put('say-all')
  expect(await land('one')).toContain('say-all')
  expect(await land('two', () => put('tab-work'))).toEqual([])
  // The engine doesn't always say the field took the cursor back: what is typed there does.
  expect(await land('three')).toContain('say-all')
  const typing = await land('four', () => put('tab-work').then(() => ui.input({ key: 'say-all', text: 'half a thought', kind: 'change' })))
  expect(typing).toContain('say-all')
  await ui.unmount()
})

test('Gemini signed out is said at once, not after the minute agy waits for a sign-in', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply, { stderr: argv => (isAgy(argv) ? 'Authentication required. Please visit the URL to log in:\n  https://accounts.example/x\n' : ''), slow: argv => (isAgy(argv) ? 60_000 : 0) })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'biminal gemini' })
  const ui = await $.ui.mount(REAL)
  await settle(clock, 14)
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  const seen = await shown(ui)
  expect(seen).toContain('sign in')
  expect(seen).not.toContain('accounts.example')
  await ui.unmount()
})

test('with no window, as under claude -p, a question looks up no limits', async ($, on) => {
  on('session.surfaces', () => ({ value: [] }))
  const clock = engine(on, [], reply)
  await $.session.start(START)
  const asked = $.tool.call({ tool: 'mcp__council__ask', guest: 'gemini', question: 'hi' } as never)
  await settle(clock)
  expect(JSON.stringify(await asked)).toContain('answered in')
  expect(ran.filter(a => a.includes('/usage'))).toEqual([])
})

test('names a person may type', () => {
  expect(['opencode', 'OpenCode', 'qwen-code', 'muse', 'Kilo', 'copilot', 'llama'].map(guestNamed)).toEqual(['opencode', 'opencode', 'qwen', 'muse', 'kilo', 'copilot', null])
  expect(parseLineup('triminal muse and qwen')).toEqual({ kind: 'open', members: ['qwen', 'muse'] })
  expect(parseLineup('gpt gemini qwen muse').kind).toBe('wrong')
  // A bare name opens with the agents found here, in order.
  expect(parseLineup('triminal', ['opencode', 'kilo', 'qwen'])).toEqual({ kind: 'open', members: ['opencode', 'kilo'] })
  expect(parseLineup('quadriminal', ['gpt', 'opencode', 'kilo', 'qwen'])).toEqual({ kind: 'open', members: ['gpt', 'opencode', 'kilo'] })
  expect(seated(['muse', 'gpt', 'gemini', 'qwen'])).toEqual(['gpt', 'gemini', 'qwen'])
})

// ---------------------------------------------------------------- in the pane

function terminal(on: On): void {
  on('session.surfaces', () => ({ value: ['terminal'] as const }))
  on('ui.close', () => ({ value: undefined as never }))
}

/** The PATH search on Windows, finding OpenCode, Kilo and Qwen besides the usual three. */
const more = (argv: readonly string[]) =>
  argv[0] === 'where'
    ? { exitCode: 0, stdout: `C:\\node\\node.exe\r\n${NPM}\\opencode.cmd\r\n${NPM}\\kilo.cmd\r\nC:\\l\\qwen.exe\r\n` }
    : argv.at(-1) === '--version'
      ? { exitCode: 0, stdout: 'opencode v2.5.1' }
      : argv.at(-2) === 'models' && argv.at(-1) === '--standalone'
        ? { exitCode: 0, stdout: 'opencode/big-pickle\nopencode/deepseek-v4.1-flash-free\n' }
        : undefined
const FILES = { [`${NPM}\\opencode.cmd`]: EXE_SHIM, [`${NPM}\\kilo.cmd`]: NODE_SHIM('@kilocode\\cli\\bin\\kilo') }
const isOpencode = (argv: readonly string[]): boolean => argv.some(a => a.endsWith('opencode.exe'))
const reply = (argv: readonly string[]): string => (isOpencode(argv) ? ['{"type":"council","pid":4242}', ...OPENCODE].join('\n') : isCmdc(argv) ? cmdcSays('done here') : isAgy(argv) ? AGY : CODEX_ASK)

test('the picker lists what is installed, names the rest, and seats three at most', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply, { run: more, files: FILES })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: '' })
  const ui = await $.ui.mount(REAL)
  const first = await shown(ui)
  for (const name of ['[ ] OpenCode', '[ ] Kilo', '[ ] Qwen', 'Once installed: Muse and Copilot too.']) expect(first).toContain(name)
  await ui.press({ key: 'tick-opencode' })
  await settle(clock, 2)
  await ui.press({ key: 'tick-kilo' })
  await settle(clock, 2)
  expect(toasts.at(-1)).toContain('3 agents at most')
  expect(await shown(ui)).toContain('[ ] Kilo')
  await ui.unmount()
})

test('OpenCode answers in a lane of its own, goes on in the same chat, and is stopped with its server', async ($, on) => {
  terminal(on)
  const spawned: string[][] = []
  const clock = engine(on, spawned, reply, { run: more, files: FILES, slow: () => (spawned.length === 2 ? 30_000 : 0) })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'biminal opencode' })
  const ui = await $.ui.mount(REAL)
  await settle(clock, 14)
  await ui.input({ key: 'say-all', text: 'what is the code word?' })
  await settle(clock)
  const argv = spawned[0] ?? []
  expect(argv[0]).toBe('C:\\node\\node.exe')
  expect(argv).toContain(`${NPM}\\node_modules\\@opencode\\cli\\bin\\opencode.exe`)
  expect(argv).toContain('plan')
  expect(stdins[0]).toContain('You are OpenCode')
  expect(envs[0]?.OPENCODE_CONFIG_CONTENT).toContain('"deny"')
  expect(folders[0]).toBe('C:\\proj')
  const drawn = await shown(ui)
  expect(drawn).toContain('heron')
  expect(drawn).toContain('OpenCode')
  await ui.input({ key: 'say-all', text: 'and again?' })
  await settle(clock, 3)
  expect(spawned[1]?.join(' ')).toContain('--session ses_d4e857')
  await ui.input({ key: 'say-all', text: '/stop' })
  await settle(clock, 3)
  expect(ran.some(a => a[0] === 'taskkill' && a[2] === '4242')).toBe(true)
  await ui.input({ key: 'say-all', text: '/model' })
  await settle(clock, 3)
  expect(await shown(ui)).toContain('deepseek-v4.1-flash-free')
  await ui.unmount()
})

test('Kilo ending without a word is asked once more', async ($, on) => {
  terminal(on)
  const spawned: string[][] = []
  const clock = engine(on, spawned, () => (spawned.length === 1 ? '{"type":"council","pid":9}' : KILO.join('\n')), { run: more, files: FILES })
  await $.session.start(START)
  await $.command.run({ ...RUN, command: 'council', args: 'biminal kilo' })
  const ui = await $.ui.mount(REAL)
  await settle(clock, 14)
  await ui.input({ key: 'say-all', text: 'hi' })
  await settle(clock)
  expect(spawned).toHaveLength(2)
  expect(spawned[0]).toContain('--import')
  expect(await shown(ui)).toContain('All done.')
  await ui.unmount()
})

for (const [name, tail, expected] of [
  ['followed by an answer is no failure', [{ type: 'item.completed', item: { type: 'agent_message', text: 'All done.' } }, { type: 'turn.completed', usage: {} }], 'All done.'],
  ['with no answer after it is the reason', [], 'Model metadata not found'],
] as const)
  test(`a notice from Codex ${name}`, async ($, on) => {
    terminal(on)
    const lines = [{ type: 'item.completed', item: { type: 'error', message: 'Model metadata not found' } }, { type: 'error', message: 'Model metadata not found' }, ...tail]
    const clock = engine(on, [], () => lines.map(l => JSON.stringify(l)).join('\n'))
    await $.session.start(START)
    await $.command.run({ ...RUN, command: 'council', args: 'biminal gpt' })
    const ui = await $.ui.mount(REAL)
    await settle(clock, 14)
    await ui.input({ key: 'say-all', text: 'hi' })
    await settle(clock)
    const seen = await shown(ui)
    expect(seen).toContain(expected)
    expect(seen.includes('Model metadata')).toBe(expected !== 'All done.')
    await ui.unmount()
  })

test('a CLI that is not installed is left out, with where to get it', async ($, on) => {
  terminal(on)
  engine(on, [], reply)
  await $.session.start(START)
  const r = await $.command.run({ ...RUN, command: 'council', args: 'muse' })
  expect(r.text).toContain('Muse is left out')
  expect(r.text).toContain('dev.meta.ai')
})

test('on macOS and Linux: found in one look, run on the PATH they were found on, and stopped whole', async ($, on) => {
  terminal(on)
  const spawned: string[][] = []
  const hello = (argv: readonly string[]): string => `{"type":"council","pid":501}\n${argv.includes('/opt/homebrew/bin/codex') ? CODEX_ASK : AGY}`
  const clock = engine(on, spawned, hello, { posix: { node: '/usr/bin/node', codex: '/opt/homebrew/bin/codex', agy: '/home/me/.local/bin/agy' }, slow: () => 30_000 })
  await $.session.start({ ...START, cwd: '/home/me/proj' })
  expect(ran.filter(a => a[0] === 'where')).toHaveLength(0)
  await $.command.run({ ...RUN, command: 'council', args: 'triminal' })
  const ui = await $.ui.mount(REAL)
  await settle(clock, 14)
  expect(await shown(ui)).toContain('ctrl+x tab to type here')
  await ui.input({ key: 'say-all', text: 'hello' })
  await settle(clock, 3)
  expect(spawned.map(a => a.slice(0, 2))).toEqual([
    ['/bin/sh', '-c'],
    ['/bin/sh', '-c'],
  ])
  expect(spawned.map(a => a[3])).toEqual(['/opt/homebrew/bin/codex', '/home/me/.local/bin/agy'])
  expect(envs.map(e => e?.PATH)).toEqual(['/usr/bin:/opt/homebrew/bin', '/usr/bin:/opt/homebrew/bin'])
  await ui.input({ key: 'say-all', text: '/stop' })
  await settle(clock, 3)
  expect(ran.filter(a => a[0] === '/bin/sh' && a.at(-1) === '501')).toHaveLength(2)
  expect(ran.some(a => a[0] === 'taskkill')).toBe(false)
  await ui.unmount()
})

test('a first run where only OpenCode and Qwen are installed opens with those two', async ($, on) => {
  terminal(on)
  const clock = engine(on, [], reply, { posix: { opencode: '/usr/local/bin/opencode', qwen: '/usr/local/bin/qwen' } })
  await $.session.start({ ...START, cwd: '/home/me/proj' })
  const ui = await $.ui.mount(REAL)
  await settle(clock, 2)
  for (const key of ['to-opencode', 'to-qwen']) expect(await ui.find({ key })).toBeDefined()
  expect(await ui.find({ key: 'to-gpt' })).toBeUndefined()
  await ui.unmount()
})
