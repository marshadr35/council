// What the council tests share: the engine's mocks, recorded CLI output, the pane mount.

import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

import type { GuestId } from '../types'

// Recorded from real runs on this machine (codex-cli 0.169.0, agy 1.5.18), trimmed.
export const CODEX_ASK = [
  '{"type":"thread.started","thread_id":"01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5"}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"four"}}',
  '{"type":"turn.completed","usage":{"input_tokens":30750,"cached_input_tokens":15232,"output_tokens":5}}',
].join('\n')

export const AGY = [
  '{"event":"init","conversation_id":"fce67ac9-d2ea-4c5a-9032-2f7ba341f78a","init":{"cwd":"C:\\\\x","tools":["run_command"]}}',
  '{"event":"step_update","step_update":{"conversation_id":"fce67ac9","step_index":0,"state":"DONE","step_type":"user_input"}}',
  '{"event":"step_update","step_update":{"conversation_id":"fce67ac9","step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"Get-ChildItem -File | Select-Object Name"}}}}',
  '{"event":"step_update","step_update":{"conversation_id":"fce67ac9","step_index":3,"state":"ACTIVE","step_type":"agent_response","text_delta":"There are "}}',
  '{"event":"step_update","step_update":{"conversation_id":"fce67ac9","step_index":3,"state":"ACTIVE","step_type":"agent_response","text_delta":"15 files."}}',
  '{"event":"result","result":{"conversation_id":"fce67ac9","status":"SUCCESS","response":"There are 15 files.\\n","structured_output":{"done":true,"say":"x"},"usage":{"input_tokens":11209,"output_tokens":5028,"thinking_tokens":5026}}}',
].join('\n')

/** A Codex run that says `text`, on the same thread as CODEX_ASK. */
export const codexSays = (text: string): string =>
  [
    '{"type":"thread.started","thread_id":"01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5"}',
    JSON.stringify({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text } }),
    '{"type":"turn.completed","usage":{"input_tokens":30750,"cached_input_tokens":15232,"output_tokens":5}}',
  ].join('\n')

export const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } } as const

export const AGY_EXE = 'C:\\Local\\agy\\bin\\agy.exe'
export const isAgy = (argv: readonly string[]): boolean => argv[0] === AGY_EXE

/** What each spawned CLI was given as its prompt, in spawn order. */
export const stdins: string[] = []
/** Toasts the mod showed, and text it copied, since `engine()`. */
export const toasts: string[] = []
export const copied: string[] = []
/** The folder each CLI was started in, in spawn order. */
export const folders: (string | undefined)[] = []

/** What a guest was told: Codex reads stdin, agy takes its prompt in argv. */
export const said = (spawned: readonly string[][], i: number): string => (isAgy(spawned[i] ?? []) ? (spawned[i] ?? []).join(' ') : (stdins[i] ?? ''))

type RunResult = { exitCode: number; stdout: string; stderr?: string }

export type EngineOptions = {
  /** A CLI that is not installed here. */
  missing?: GuestId
  /** Answers a `process.run` first; undefined falls through to the node path. */
  run?: (argv: readonly string[]) => RunResult | Promise<RunResult | undefined> | undefined
  /** Keeps a CLI's reply running: its first lines now, the rest after this many ms of the mocked clock. */
  slow?: (argv: readonly string[]) => number
  /** What a CLI says on its error output before anything else. */
  stderr?: (argv: readonly string[]) => string
  /** A CLI that writes a line at a time, this many ms apart. */
  pace?: (argv: readonly string[]) => number
  /** What earlier sessions left in the mod's store. */
  store?: Readonly<Record<string, unknown>>
  /** That store itself, for a test that looks at what was kept. */
  kept?: Map<string, unknown>
  /** Where the mocked clock starts, in ms (1 000 unless given). */
  now?: number
  /** Files the mod may read, by path; the person's own keybindings are always there. */
  files?: Readonly<Record<string, string>>
  /** macOS or Linux instead of Windows: what `command -v` finds there, by name. */
  posix?: Readonly<Record<string, string>>
}

/** Files a test puts on the disk before or after `engine()`, by how their path ends. */
const disks = new WeakMap<object, Readonly<Record<string, string>>>()
export const onDisk = (on: On, files: Readonly<Record<string, string>>): void => void disks.set(on, files)

/** The person's own keys, as their keybindings.json has them. */
const KEYS = '{"bindings":[{"context":"Chat","bindings":{"alt+c":"abovePrompt:focus"}},{"context":"Pane","bindings":{"alt+c":"abovePrompt:leave","ctrl+x tab":"abovePrompt:leave"}}]}'
/** What each spawned CLI was given in its environment, in spawn order. */
export const envs: (Readonly<Record<string, string>> | undefined)[] = []
/** Every `process.run`, in order. */
export const ran: string[][] = []

export function engine(on: On, spawned: string[][], reply: (argv: readonly string[]) => string, opts: EngineOptions = {}): ReturnType<typeof mock.clock> {
  stdins.length = 0
  toasts.length = 0
  copied.length = 0
  const clock = mock.clock(on, { now: opts.now ?? 1_000 })
  folders.length = 0
  const kept = opts.kept ?? new Map<string, unknown>()
  for (const [k, v] of Object.entries(opts.store ?? {})) kept.set(k, v)
  on('store.get', (_, e) => ({ value: kept.get(e.key) as never }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    kept.delete(e.key)
    return { value: undefined }
  })
  envs.length = 0
  ran.length = 0
  const { posix } = opts
  mock.env(on, posix === undefined ? { APPDATA: 'C:\\AppData', LOCALAPPDATA: 'C:\\Local', USERPROFILE: 'C:\\Users\\me' } : { HOME: '/home/me' })
  on('fs.read', (_, e) => {
    const text = Object.entries({ ...disks.get(on), ...opts.files }).find(([end]) => e.path.endsWith(end))?.[1] ?? (/[\\/]\.claude[\\/]keybindings\.json$/.test(e.path) && posix === undefined ? KEYS : undefined)
    if (text === undefined) throw new Error(`ENOENT: ${e.path}`)
    return { value: text as never }
  })
  const cli = opts.missing === undefined ? null : opts.missing === 'gemini' ? 'agy' : opts.missing === 'gpt' ? 'codex' : 'command-code'
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: posix === undefined ? 'C:\\data' : '/home/me/data' } }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.exists', (_, e) => ({ value: cli === null || !e.path.toLowerCase().includes(cli) }))
  on('process.run', async (_, e) => {
    ran.push([...e.argv])
    const mine = await opts.run?.(e.argv)
    const done = (r: RunResult): { value: { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: false; isStderrTruncated: false } } => ({
      value: { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false },
    })
    if (mine !== undefined) return done(mine)
    if (posix !== undefined) {
      const names = Object.entries(posix).map(([name, file]) => `${name} ${file}`)
      return done({ exitCode: 0, stdout: e.argv[0] === '/bin/sh' && e.argv.includes('codex') ? ['PATH /usr/bin:/opt/homebrew/bin', ...names, ''].join('\n') : '' })
    }
    return done({ exitCode: 0, stdout: 'C:\\node\\node.exe\r\n' })
  })
  on('session.redact', (_, e) => ({ value: (e as unknown as { text: string }).text }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__council__${e.name}` } }))
  on('agent.register', (_, e) => ({ value: { agent: `council:${e.name}` } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push((e as unknown as { text: string }).text)
    return { value: undefined as never }
  })
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true as const } }
  })
  on('ui.status', () => ({ value: undefined as never }))
  on('process.spawn', async function* (_, e) {
    spawned.push([...e.argv])
    stdins.push(e.input ?? '')
    folders.push(e.cwd)
    envs.push(e.env)
    const text = reply(e.argv)
    const said = opts.stderr?.(e.argv) ?? ''
    if (said !== '') yield { stream: 'stderr' as const, text: said }
    const wait = opts.slow?.(e.argv) ?? 0
    const pace = opts.pace?.(e.argv) ?? 0
    if (pace > 0) {
      for (const line of text.split('\n')) {
        await clock.sleep(pace)
        yield { stream: 'stdout' as const, text: `${line}\n` }
      }
    } else if (wait > 0) {
      const lines = text.split('\n')
      yield { stream: 'stdout' as const, text: `${lines.slice(0, 3).join('\n')}\n` }
      await clock.sleep(wait)
      const rest = lines.slice(3).join('\n')
      if (rest !== '') yield { stream: 'stdout' as const, text: rest }
    } else {
      yield { stream: 'stdout' as const, text }
    }
    return { value: { code: 0, signal: null } }
  })
  return clock
}

/** The Talk pane as a surface draws it: docked, `columns` × `rows`. */
export const paneAt = (columns: number, rows: number, placement: 'dock' | 'inline' = 'dock') =>
  ({
    plugin: 'council',
    component: 'Pane',
    requestId: 'council',
    surface: 'terminal',
    props: { title: 'Council', isFocused: false, bodyColumns: columns, placement, scroll: { offset: 0, bodyRows: rows }, view: {} },
  }) as const

export const PANE_MOUNT = paneAt(66, 40)

/** Lets queued replies and the draw-then-clear timers run. */
export async function settle(clock: ReturnType<typeof mock.clock>, steps = 20): Promise<void> {
  for (let i = 0; i < steps; i++) await clock.advance(100)
}

export const isCmdc = (argv: readonly string[]): boolean => argv.some(a => a.includes('command-code'))

// Recorded from a real automatic run (CommandCode with SubQ Savant, 2026-12-12), trimmed; the folder is C:\x.
export const CMDC_RUN = [
  '{"type":"council","pid":22400}',
  '{"type":"event","event":{"type":"run_start","sessionId":"d0e7c1b3-0aa8-4e39-b9bb-87eca6f166ae"}}',
  '{"type":"event","event":{"type":"turn_start","turnNumber":1}}',
  '{"type":"event","event":{"type":"message_start"}}',
  '{"type":"event","event":{"type":"text_delta","delta":"I\'ll"}}',
  '{"type":"event","event":{"type":"message_update","message":{"content":"I\'ll"}}}',
  '{"type":"event","event":{"type":"text_delta","delta":" read"}}',
  '{"type":"event","event":{"type":"message_end","content":[{"type":"text","text":"I\'ll read nums.txt first."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"file_path":"C:\\\\x\\\\nums.txt"}}]}}',
  '{"type":"event","event":{"type":"tool_queued","toolCallId":"call_1","toolName":"read_file","input":{"file_path":"C:\\\\x\\\\nums.txt"}}}',
  '{"type":"event","event":{"type":"tool_running","toolCallId":"call_1","toolName":"read_file","description":null}}',
  '{"type":"event","event":{"type":"tool_completed","toolCallId":"call_1","toolName":"read_file","result":[{"type":"text","text":"Read 1/1 file, 3 lines"}],"deferred":false}}',
  '{"type":"event","event":{"type":"message_start"}}',
  '{"type":"event","event":{"type":"tool_queued","toolCallId":"call_2","toolName":"shell_command","input":{"command":"node -e \\"process.exit(3)\\"","description":"Run node"}}}',
  '{"type":"event","event":{"type":"tool_completed","toolCallId":"call_2","toolName":"shell_command","result":[{"type":"text","text":"Exit code: 3"}],"deferred":false}}',
  '{"type":"result","subtype":"success","sessionId":"d0e7c1b3-0aa8-4e39-b9bb-87eca6f166ae","stopReason":"end_turn","usage":{"inputTokens":91504,"outputTokens":350,"cacheReadTokens":56832,"cacheWriteTokens":0},"durationMs":14144,"finalText":"Wrote 6 to sum.txt, and the node command exited with code 3."}',
].join('\n')

/** A short CommandCode run on the same chat; `subtype` as it ends. */
export const cmdcSays = (text: string, subtype: 'success' | 'max_turns' | 'error' = 'success'): string =>
  [
    '{"type":"council","pid":22400}',
    '{"type":"event","event":{"type":"run_start","sessionId":"d0e7c1b3-0aa8-4e39-b9bb-87eca6f166ae"}}',
    '{"type":"event","event":{"type":"message_start"}}',
    JSON.stringify({ type: 'result', subtype, usage: { inputTokens: 10, outputTokens: 5 }, ...(subtype === 'error' ? { error: text } : { finalText: text }) }),
  ].join('\n')
