// Pure helpers: reading the CLIs' JSON lines, and the prompts the council sends.
// Nothing here touches `$`, so the tests drive it directly.

import type { GuestId, GuestSettings } from '../types'

/** Every agent Council can seat, in drawing order. */
export const GUESTS: readonly GuestId[] = ['gpt', 'gemini', 'commandcode', 'opencode', 'kilo', 'qwen', 'muse', 'copilot']

/** The agents that are found and then only asked: read-only always, automatic rounds included. */
export const OTHERS = ['opencode', 'kilo', 'qwen', 'muse', 'copilot'] as const
export type OtherId = (typeof OTHERS)[number]
export const isOther = (id: unknown): id is OtherId => (OTHERS as readonly unknown[]).includes(id)

/** A value for each agent. */
export const perGuest = <T>(make: (id: GuestId) => T): Record<GuestId, T> => Object.fromEntries(GUESTS.map(id => [id, make(id)])) as Record<GuestId, T>

/** A stored record with every agent in it: an earlier version knew fewer. */
export const filled = <T>(stored: Partial<Record<GuestId, T>>, none: T): Record<GuestId, T> => perGuest(id => stored[id] ?? none)

export const GUEST_NAME: Record<GuestId, string> = {
  gpt: 'GPT (Codex)',
  gemini: 'Gemini (agy)',
  commandcode: 'CommandCode',
  opencode: 'OpenCode',
  kilo: 'Kilo',
  qwen: 'Qwen Code',
  muse: 'Muse Code',
  copilot: 'Copilot',
}
export const SEAT_NAME: Record<GuestId | 'claude', string> = {
  gpt: 'GPT',
  gemini: 'Gemini',
  commandcode: 'CommandCode',
  opencode: 'OpenCode',
  kilo: 'Kilo',
  qwen: 'Qwen',
  muse: 'Muse',
  copilot: 'Copilot',
  claude: 'Claude',
}
/** The same where room is short: a chip, a button under a reply. */
export const SHORT_NAME: Record<GuestId, string> = { ...SEAT_NAME, commandcode: 'CmdCode' }
/** And where it is shorter still. */
export const TINY_NAME: Record<GuestId, string> = { ...SHORT_NAME, commandcode: 'Cmd', opencode: 'Open' }
export const CLI_NAME: Record<GuestId, string> = { ...GUEST_NAME, gpt: 'Codex', gemini: 'agy' }

/** `GPT`, `GPT and Gemini`, `GPT, Gemini and CommandCode`. */
export const andList = (names: readonly string[], word = 'and'): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1] ?? ''}`)

/** Each seat's colour, from the theme: GPT teal, Gemini purple, CommandCode pink, OpenCode blue, Kilo amber, Qwen lavender, Muse green, Copilot white, Claude orange. */
export const SEAT_COLOR: Record<GuestId | 'claude', string> = {
  claude: 'claude',
  gpt: 'planMode',
  gemini: 'merged',
  commandcode: 'bashBorder',
  opencode: 'ide',
  kilo: 'warning',
  qwen: 'suggestion',
  muse: 'success',
  copilot: 'text',
}

export const kTokens = (n: number): string => (n < 1000 ? String(n) : n < 100_000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`)

export const mmss = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/

/**
 * Gemini's model and effort as agy combines them: a family (`gemini-4-carbon`) and a level.
 * 0.4 could store a full id (`gemini-4-carbon-high`); agy refuses that beside `--effort`,
 * so the id's level is split off, and a level the person chose with /effort wins.
 */
export function geminiChoice(s: GuestSettings): { family: string | null; effort: string | null } {
  if (s.model === null || s.model === '') return { family: null, effort: s.effort }
  const m = EFFORT_SUFFIX.exec(s.model)
  return { family: m ? s.model.slice(0, m.index) : s.model, effort: s.effort ?? m?.[1] ?? null }
}

export const isGuest = (v: unknown): v is GuestId => (GUESTS as readonly unknown[]).includes(v)

/** An agent by any name a person may type for it. */
export function guestNamed(word: string): GuestId | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (w === 'gpt' || w === 'codex') return 'gpt'
  if (w === 'gemini' || w === 'agy') return 'gemini'
  if (w === 'cmdcode' || w === 'cmdc' || w === 'cmd') return 'commandcode'
  if (w === 'qwencode' || w === 'musecode' || w === 'kilocode') return guestNamed(w.slice(0, -4))
  return isGuest(w) ? w : null
}

// ---------------------------------------------------------------- streams

/** Splits a chunked stream into whole lines. */
export function lineSplitter(): { push: (text: string) => string[]; end: () => string[] } {
  let rest = ''
  const clean = (l: string): string => l.replace(/\r$/, '')
  return {
    push(text) {
      const parts = (rest + text).split('\n')
      rest = parts.pop() ?? ''
      return parts.map(clean).filter(l => l.trim() !== '')
    },
    end() {
      const last = clean(rest).trim()
      rest = ''
      return last === '' ? [] : [last]
    },
  }
}

/** What one JSON line of a guest's output means, in the council's words. */
export type GuestEvent =
  | { kind: 'thread'; id: string }
  /** A whole message (Codex says each in one piece). */
  | { kind: 'say'; text: string }
  /** A piece of a message (agy streams them), keyed by its step. */
  | { kind: 'delta'; key: string; text: string }
  | { kind: 'action'; text: string; phase: 'start' | 'done' | 'failed' }
  /** `isCut`: it ran out of turns, so the text is where it got to. */
  | { kind: 'result'; text: string; structured: unknown; isCut?: boolean }
  | { kind: 'usage'; input: number; output: number }
  /** `isNotice`: only a failure if no answer comes after all. */
  | { kind: 'error'; text: string; isNotice?: true }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** A CLI's usage report as the council counts it; none when it reported nothing. */
function usageOf(u: unknown): GuestEvent[] {
  const o = obj(u)
  const input = num(o.input_tokens)
  const output = num(o.output_tokens)
  return input + output > 0 ? [{ kind: 'usage', input, output }] : []
}

export function parseJsonLine(line: string): Obj | null {
  const t = line.trim()
  if (!t.startsWith('{')) return null
  try {
    return obj(JSON.parse(t))
  } catch {
    return null
  }
}

/** A shell command as a person would read it: no `"…pwsh.exe" -NoProfile -Command '…'` wrapper. */
export function shortCommand(command: string): string {
  let c = command.trim()
  const wrapped = c.match(/^"?[^"]*?(?:pwsh|powershell|bash|sh|cmd)(?:\.exe)?"?\s+(?:-NoProfile\s+|-NoLogo\s+)*(?:-Command|-lc|-c|\/c)\s+([\s\S]*)$/i)
  if (wrapped?.[1] !== undefined) c = wrapped[1].trim()
  if ((c.startsWith("'") && c.endsWith("'")) || (c.startsWith('"') && c.endsWith('"'))) c = c.slice(1, -1)
  return oneLine(c, 90)
}

export function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** `codex exec --json` events. */
export function parseCodex(o: Obj): GuestEvent[] {
  const type = str(o.type)
  if (type === 'thread.started') return str(o.thread_id) ? [{ kind: 'thread', id: str(o.thread_id) }] : []
  if (type === 'turn.completed') return usageOf(o.usage)
  if (type === 'turn.failed') return [{ kind: 'error', text: str(obj(o.error).message) || 'the turn failed' }]
  // Codex says "reconnecting" and "unknown model, using defaults" this way too, and then goes on.
  if (type === 'error') return [{ kind: 'error', text: str(o.message) || 'error', isNotice: true }]
  if (type !== 'item.started' && type !== 'item.completed' && type !== 'item.updated') return []
  const item = obj(o.item)
  const isDone = type === 'item.completed'
  switch (str(item.type)) {
    case 'agent_message':
      return isDone && str(item.text) ? [{ kind: 'say', text: str(item.text) }] : []
    case 'command_execution': {
      if (type === 'item.updated') return []
      const failed = isDone && typeof item.exit_code === 'number' && item.exit_code !== 0
      return [{ kind: 'action', text: `ran ${shortCommand(str(item.command))}`, phase: !isDone ? 'start' : failed ? 'failed' : 'done' }]
    }
    case 'file_change': {
      if (!isDone) return []
      const changes = Array.isArray(item.changes) ? item.changes.map(c => str(obj(c).path)).filter(Boolean) : []
      return [{ kind: 'action', text: `edited ${oneLine(changes.map(shortPath).join(', '), 80)}`, phase: 'done' }]
    }
    case 'mcp_tool_call':
      return isDone ? [{ kind: 'action', text: `used ${str(item.server)}.${str(item.tool)}`, phase: 'done' }] : []
    case 'web_search':
      return isDone ? [{ kind: 'action', text: `searched the web for ${oneLine(str(item.query), 70)}`, phase: 'done' }] : []
    case 'error':
      return [{ kind: 'error', text: str(item.message), isNotice: true }]
    default:
      return []
  }
}

/** `agy --output-format stream-json` events. */
export function parseAgy(o: Obj): GuestEvent[] {
  const event = str(o.event)
  if (event === 'init') return str(o.conversation_id) ? [{ kind: 'thread', id: str(o.conversation_id) }] : []
  if (event === 'result') {
    const r = obj(o.result)
    const used = usageOf(r.usage)
    if (str(r.status) !== 'SUCCESS') return [...used, { kind: 'error', text: str(r.error) || `agy ended: ${str(r.status) || 'unknown'}` }]
    return [...used, { kind: 'result', text: str(r.response), structured: r.structured_output }]
  }
  if (event !== 'step_update') return []
  const s = obj(o.step_update)
  const stepType = str(s.step_type)
  if (stepType === 'agent_response') {
    const delta = str(s.text_delta)
    return delta ? [{ kind: 'delta', key: `s${String(s.step_index)}`, text: delta }] : []
  }
  if (stepType === 'tool') {
    const info = obj(s.tool_info)
    const name = str(s.tool_name) || str(info.name) || 'tool'
    const params = obj(info.parameters)
    const first = Object.values(params).find(v => typeof v === 'string' && v.trim() !== '')
    const about = typeof first === 'string' ? ` ${name === 'run_command' ? shortCommand(first) : oneLine(shortPath(first), 80)}` : ''
    const state = str(s.state)
    return [{ kind: 'action', text: `${AGY_VERB[name] ?? name.replace(/_/g, ' ')}${about}`, phase: state === 'DONE' ? 'done' : state === 'ERROR' || state === 'FAILED' ? 'failed' : 'start' }]
  }
  return []
}

/** agy's tool names as a person says what was done. */
const AGY_VERB: Record<string, string> = {
  view_file: 'read',
  run_command: 'ran',
  list_dir: 'listed',
  grep_search: 'searched',
  find_by_name: 'looked for',
  write_to_file: 'wrote',
  replace_file_content: 'edited',
  multi_replace_file_content: 'edited',
  sed_file: 'edited',
  read_url_content: 'read',
  search_web: 'searched the web for',
  command_status: 'checked',
}

/** CommandCode's tool names as a person says what was done. */
const CMDC_VERB: Record<string, string> = {
  read_file: 'read',
  read_multiple_files: 'read',
  write_file: 'wrote',
  edit_file: 'edited',
  multi_edit: 'edited',
  shell_command: 'ran',
  read_directory: 'listed',
  list_directory: 'listed',
  grep: 'searched for',
  glob: 'looked for',
  web_search: 'searched the web for',
  web_fetch: 'read',
}

const firstText = (content: unknown): string =>
  (Array.isArray(content) ? content : [])
    .map(b => (str(obj(b).type) === 'text' ? str(obj(b).text) : ''))
    .filter(t => t !== '')
    .join('\n')

/**
 * `cmdc -p --output-format json` events. A reader for one run: a tool's end names only its call,
 * and the pieces of text carry no message id, so it remembers both.
 */
export function cmdcReader(): (o: Obj) => GuestEvent[] {
  const calls = new Map<string, string>()
  let message = 0
  return o => {
    if (str(o.type) === 'result') {
      const u = obj(o.usage)
      const input = num(u.inputTokens)
      const output = num(u.outputTokens)
      const used: GuestEvent[] = input + output > 0 ? [{ kind: 'usage', input, output }] : []
      const subtype = str(o.subtype)
      if (subtype === 'success') return [...used, { kind: 'result', text: str(o.finalText), structured: undefined }]
      if (subtype === 'max_turns') return [...used, { kind: 'result', text: str(o.finalText) || 'It ran out of turns before writing a report.', structured: undefined, isCut: true }]
      return [...used, { kind: 'error', text: (str(o.error) || str(o.finalText) || `CommandCode ended: ${subtype || 'unknown'}`).replace(/^Error:\s*/, '') }]
    }
    const e = obj(o.event)
    switch (str(e.type)) {
      case 'run_start':
        return str(e.sessionId) ? [{ kind: 'thread', id: str(e.sessionId) }] : []
      case 'message_start':
        message += 1
        return []
      case 'text_delta':
        return str(e.delta) ? [{ kind: 'delta', key: `m${message}`, text: str(e.delta) }] : []
      case 'message_end': {
        const said = firstText(e.content).trim()
        return said ? [{ kind: 'say', text: said }] : []
      }
      case 'tool_queued': {
        const name = str(e.toolName) || 'tool'
        const input = obj(e.input)
        const paths = Array.isArray(input.paths) ? input.paths.filter((x): x is string => typeof x === 'string') : []
        const path = str(input.file_path) || str(input.path) || (paths[0] ?? '')
        const first = str(input.command) || path || Object.values(input).find((v): v is string => typeof v === 'string' && v.trim() !== '') || ''
        const about = first === '' ? '' : ` ${name === 'shell_command' ? shortCommand(first) : oneLine(first === path ? shortPath(first) : first, 80)}`
        const more = paths.length > 1 ? ` and ${paths.length - 1} more` : ''
        const text = `${CMDC_VERB[name] ?? name.replace(/_/g, ' ')}${about}${more}`
        calls.set(str(e.toolCallId), text)
        return [{ kind: 'action', text, phase: 'start' }]
      }
      case 'tool_completed': {
        const id = str(e.toolCallId)
        const text = calls.get(id)
        if (text === undefined) return []
        calls.delete(id)
        const code = /^Exit code: (-?\d+)/.exec(firstText(e.result))?.[1]
        const isFailed = e.isError === true || (code !== undefined && code !== '0')
        return [{ kind: 'action', text, phase: isFailed ? 'failed' : 'done' }]
      }
      default:
        return []
    }
  }
}

/** The bulk of a long run: the whole message again for every piece of it. Skipped unread. */
export const isCmdcNoise = (line: string): boolean => /^\{"type":"event","event":\{"type":"(?:message_update|tool_update|model_trace)"/.test(line)

/**
 * Loaded before a CLI that runs on node: its first line of output names its process. Windows
 * ends one process and leaves what it started running, so Stop has to know where the tree begins.
 */
export const PID_HELLO = "data:text/javascript,console.log(JSON.stringify(%7Btype:'council',pid:process.pid%7D))"
export const helloPid = (o: Obj): number | null => (o.type === 'council' && num(o.pid) > 0 ? num(o.pid) : null)

/** A tool call Claude Code runs for a borrowed brain, in plain words: `Read README.md`, not its JSON. */
export function describeCall(tool: string, input: Record<string, unknown>): string {
  const path = str(input.file_path) || str(input.path) || str(input.notebook_path)
  if (tool === 'Bash') return `ran ${shortCommand(str(input.command))}`
  if (tool === 'Read') return `read ${shortPath(path)}`
  if (tool === 'Write') return `wrote ${shortPath(path)}`
  if (tool === 'Edit') return `edited ${shortPath(path)}`
  if (tool === 'Glob') return `looked for ${oneLine(str(input.pattern), 60)}`
  if (tool === 'Grep') return `searched for ${oneLine(str(input.pattern), 50)}${path ? ` in ${shortPath(path)}` : ''}`
  return `${tool} ${oneLine(JSON.stringify(input), 60)}`
}

/** About how many rows a text takes at a width, wrapped: enough to keep a chat's newest lines in view. */
export function estimateRows(text: string, width: number): number {
  const w = Math.max(8, width)
  return text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / w)), 0)
}

export function shortPath(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length <= 2 ? p : `…/${parts.slice(-2).join('/')}`
}

/** Codex writes skill-loading complaints on stderr for every run; they are no error of the run. */
export function meaningfulStderr(text: string): string {
  return text
    .split('\n')
    .filter(l => l.trim() !== '' && !/failed to load skill|codex_core::session/.test(l))
    .join('\n')
    .slice(-1500)
}

// ---------------------------------------------------------------- argv

/** `auto`: an automatic round. CommandCode alone may change files in one. */
export type GuestMode = 'ask' | 'work' | 'brain' | 'auto'

/** Turns one automatic CommandCode round may take; its own default is 100. */
export const AUTO_TURNS = 1000

export type ArgvRequest = {
  /** The rest are asked by clis.ts. */
  guest: Exclude<GuestId, OtherId>
  mode: GuestMode
  prompt: string
  threadId: string | null
  schemaPath: string | null
  effort: string | null
  /** A model other than the CLI's configured one; null keeps its own. */
  model?: string | null
  /** A screenshot that goes with the prompt. */
  image?: string | null
  /** A folder it may read besides its own. */
  addDir?: string | null
}

const withImage = (prompt: string, image: string): string => `${prompt}\n\n[A screenshot is attached as an image file: ${image}. Open it and look at it before answering.]`

/** The command for one run, and what goes on standard input. `prefix` is how the CLI is started here. */
export function buildArgv(prefix: readonly string[], r: ArgvRequest): { argv: string[]; input: string | undefined } {
  if (r.guest === 'gpt') {
    const argv = [...prefix, 'exec']
    if (r.threadId !== null) argv.push('resume')
    argv.push('--json', '--skip-git-repo-check')
    argv.push('-c', `sandbox_mode=${r.mode === 'work' ? 'workspace-write' : 'read-only'}`)
    argv.push('-c', 'approval_policy=never')
    if (r.effort !== null) argv.push('-c', `model_reasoning_effort=${r.effort}`)
    if (r.model) argv.push('-c', `model=${r.model}`)
    if (r.schemaPath !== null) argv.push('--output-schema', r.schemaPath)
    // `--image=` keeps the flag from swallowing the thread id and `-` that follow.
    if (r.image) argv.push(`--image=${r.image}`)
    if (r.threadId !== null) argv.push(r.threadId)
    argv.push('-')
    return { argv, input: r.prompt }
  }
  if (r.guest === 'commandcode') {
    const argv = [...prefix, '-p', '--output-format', 'json', '--skip-onboarding', '--no-auto-update']
    // Headless, it refuses every write and command unless --yolo is given; only an automatic round gets it.
    if (r.mode === 'auto') argv.push('--yolo', '--max-turns', String(AUTO_TURNS))
    else argv.push('--plan')
    if (r.threadId !== null) argv.push('--resume', r.threadId)
    if (r.model) argv.push('--model', r.model)
    if (r.effort !== null) argv.push('--effort', r.effort)
    if (r.addDir) argv.push('--add-dir', r.addDir)
    if (r.image) argv.push('--add-dir', r.image.replace(/[\\/][^\\/]*$/, ''))
    return { argv, input: r.image ? withImage(r.prompt, r.image) : r.prompt }
  }
  // agy takes its prompt as an argument (it does not read plain stdin).
  // agy has no attach flag: it is told to open the file, in a folder it may read.
  const prompt = r.image ? withImage(r.prompt, r.image) : r.prompt
  const argv = [...prefix, '-p', prompt, '--output-format', 'stream-json']
  if (r.image) argv.push('--add-dir', r.image.replace(/[\\/][^\\/]*$/, ''))
  if (r.threadId !== null) argv.push('--conversation', r.threadId)
  argv.push('--mode', r.mode === 'work' ? 'accept-edits' : 'plan')
  if (r.effort !== null) argv.push('--effort', r.effort)
  if (r.model) argv.push('--model', r.model)
  if (r.schemaPath !== null) argv.push('--json-schema', r.schemaPath)
  return { argv, input: undefined }
}

/** Past this, agy's prompt goes in a file it is told to read: Windows caps a command line at 32,767 characters. */
export const ARGV_PROMPT_LIMIT = 24_000

export const pointerPrompt = (path: string): string =>
  `Your complete instructions are in the file ${path}. Read that one file first (that is the only reading it needs), then follow what it says exactly.`

// ---------------------------------------------------------------- prompts

/** Who wrote a message the council sends: the human at the keyboard, or Claude asking for them. */
export type Speaker = 'person' | 'claude'

/** The line each message to a guest starts with, so it always knows who is talking. */
export const FROM_LINE: Record<Speaker, string> = {
  person: 'From the person:',
  claude: "From Claude (asking on the person's behalf):",
}

/**
 * One message in a guest's chat, the conversation the person and Claude share.
 * The first message of a conversation explains who is who; later ones carry only their From line.
 */
export function chatPrompt(a: { guest: GuestId; from: Speaker; text: string; cwd: string; isFirst: boolean; round?: { n: number; limit: number } }): string {
  const message = `${FROM_LINE[a.from]}\n${a.text}${a.round === undefined ? '' : `\n\n${roundTail(a.guest, a.cwd, a.round)}`}`
  if (!a.isFirst) return message
  return `[How this conversation works]
You are ${SEAT_NAME[a.guest]}, talking inside Claude Code (a coding assistant in the terminal) on the person's own computer, in ${a.cwd}. Two parties write to you in this one conversation, and every message starts with a line saying who wrote it:
- "${FROM_LINE.person}" is the person: the human who owns this computer, typing to you directly in a small chat box beside Claude. Talk to them as "you".
- "${FROM_LINE.claude}" is Claude, the AI assistant the person works with, asking you for a second opinion for them. Answer it as a colleague would.
Answer whoever wrote the latest message. The person sees this whole conversation; Claude sees only your replies to its own questions, so do not point Claude to earlier answers.
Keep replies short and plain: they are read in a narrow box. Use a code block only for code. This is a conversation, not a task, so do not write an implementation plan unless asked. You may read files in the folder to answer, but change nothing: this chat is read-only${a.guest === 'commandcode' ? ', except in a message marked as an automatic round' : ''}.

${message}`
}

/** The line under each message of an automatic round: what the agent may do in it, and what Claude needs back. */
export function roundTail(guest: GuestId, cwd: string, round: { n: number; limit: number }): string {
  const head = `[Automatic round ${round.n} of at most ${round.limit}. Claude reads your reply and answers it by itself; nobody is there to approve a step or answer a question mid-run.`
  if (guest !== 'commandcode') return `${head} Read-only as always: change no files.]`
  return `${head} In this round you may edit files and run commands in ${cwd}. Stay in that folder. Do not push, publish, send anything out, or delete what you did not make, unless the message above asks for exactly that. Keep going until the work asked for is finished or you are truly blocked. End with a report: what you changed, what you ran and what it printed, what is left, and anything you are unsure of. Report failures as plainly as successes.]`
}

export function helperPrompt(task: string, workdir: string, isIsolated: boolean, from: Speaker): string {
  const who =
    from === 'person'
      ? 'Task from the person (the human who owns this computer), sent to you from Claude Code:'
      : "Task from Claude, the AI assistant the person works with in Claude Code, sent to you on the person's behalf:"
  return `${who}

${task}

---
You are working as a helper inside Claude Code in ${workdir}${isIsolated ? ' (a separate git worktree made for this job, so edit freely there)' : ''}. Do the task. Claude reviews your work before anything is merged, and the person reads your report. When you are finished, reply with a short report: what you changed (file by file), what you checked or ran, and anything left undone or uncertain.`
}

export type SeatAnswer = { seat: GuestId | 'claude'; text: string }

export function tablePrompt(a: {
  seat: GuestId | 'claude'
  question: string
  cwd: string
  round: number
  rounds: number
  others: readonly SeatAnswer[]
  own: string | null
  askedBy: Speaker
  /** Who sits, Claude last; GPT, Gemini and Claude when left out. */
  seats?: readonly (GuestId | 'claude')[]
}): string {
  const me = SEAT_NAME[a.seat]
  const sat = a.seats ?? (['gpt', 'gemini', 'claude'] as const)
  const seats = andList(sat.map(id => SEAT_NAME[id]))
  const asked = askedByWords(a.askedBy)
  if (a.round === 1) {
    return `You are ${me}, one of ${['zero', 'one', 'two', 'three', 'four'][sat.length] ?? sat.length} seats (${seats}) at a roundtable inside Claude Code, on the person's own computer, in the project at ${a.cwd}. The question was ${asked}:

${a.question}

Give your own answer: your position, the reasoning behind it, and the main risk or trade-off. Be concrete and brief (at most about 350 words). You may read files in the folder for context, but do not change anything and do not write an implementation plan.`
  }
  const others = a.others.map(o => `### ${SEAT_NAME[o.seat]}\n${o.text}`).join('\n\n')
  const own = a.own !== null ? `\n\nYour previous answer was:\n\n${a.own}\n` : ''
  return `Round ${a.round} of ${a.rounds} of the roundtable (${seats}) on this question, ${asked}:

${a.question}
${own}
The other seats' latest answers:

${others}

First critique them in a few lines: where they are wrong, missing something, or better than you. Then give your revised answer. Say plainly whether you changed your mind, and on what. At most about 350 words.`
}

/** What one model is shown of another's reply, to answer: /pass and each round of /debate. */
export function crossTalk(a: { from: GuestId; reply: string; kind: 'pass' | 'debate'; note: string; round?: number; rounds?: number }): string {
  const who = SEAT_NAME[a.from]
  const quoted = a.reply
    .trim()
    .split('\n')
    .map(l => `> ${l}`)
    .join('\n')
  if (a.kind === 'pass') {
    const note = a.note ? `\n\n${a.note}` : ''
    return `Here is what ${who} told me just now, in its own chat with me:\n\n${quoted}\n\nWhat is your take? Say where you agree, where you don't, and what you would change.${note}`
  }
  return `Debate, round ${a.round ?? 2} of ${a.rounds ?? 2}. ${who} answered:\n\n${quoted}\n\nAnswer ${who} directly: where it is right, where it is wrong or missing something, and your view now. Keep it short.`
}

// ---------------------------------------------------------------- what leaves Claude's conversation

const HIDDEN = '[hidden]'
// NAME_KEY=…, `export DB_PASSWORD=…`, `aws_secret_access_key = …`, `api_key: …`, `"github_token": …`;
// the keyword must be a whole part of a snake_case name, so `keyboard =` and `tokenizer =` stay.
const SECRET_LINE =
  /^\s*(?:export\s+)?["']?(?:[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*|(?:[a-z0-9]+_)*(?:key|token|secret|password)(?:_[a-z0-9]+)*)["']?\s*[:=].*$/gm
const SECRET_TOKEN = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|xox[abprs]-[A-Za-z0-9-]{10,})/g
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const LONG_RUN = /[A-Za-z0-9_+=-]{32,}/g
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Hides what must never reach a guest: key-like tokens, KEY=value lines, email addresses,
 * and long runs mixing letters and digits (a hash, a base64 secret). Words and ids stay.
 */
export function maskSecrets(text: string): string {
  return text
    .replace(SECRET_LINE, HIDDEN)
    .replace(SECRET_TOKEN, HIDDEN)
    .replace(EMAIL, HIDDEN)
    .replace(LONG_RUN, run => (/[A-Za-z]/.test(run) && /\d/.test(run) && !UUID.test(run) ? HIDDEN : run))
}

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text)

// Rows Claude Code writes under the person's name: commands and their output, notices, the
// summary a compaction leaves, an interrupt, and a reply → Claude handed over.
const MACHINE_ROW =
  /^\s*(?:<(?:command-(?:name|message|args)|local-command-[a-z]+|bash-(?:input|stdout|stderr)|task-notification|system-reminder|user-memory-input)\b|This session is being continued from a previous conversation|The person shared (?:GPT|Gemini|CommandCode)'s reply from the Council pane|The council plugin sent a message|\[council\]|\[Request interrupted)/

/** Claude's conversation as the two of them wrote it: what may be shown to a guest. */
export function ownTurns<T extends { role: string; text: string }>(msgs: readonly T[]): T[] {
  return msgs
    .map(m => ({ ...m, text: m.text.replace(/<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g, '').trim() }))
    .filter(m => m.text !== '' && !(m.role === 'user' && MACHINE_ROW.test(m.text)))
}

// ---- the second opinion (/watch)

const WHERE = `("[^"]+"|'[^']+'|[^\\s;&|]+)`
const COMMIT = new RegExp(`(?:^|[;&|\\n])\\s*git(?:\\s+-C\\s+${WHERE})?(?:\\s+-c\\s+\\S+)*\\s+commit(?=\\s|$)`)
const CD = new RegExp(`(?:^|[;&|\\n])\\s*(?:cd|Set-Location)\\s+${WHERE}`, 'g')

/** The folder a shell command commits in, or null when it makes no commit. */
export function commitFolder(command: string, cwd: string): string | null {
  const m = COMMIT.exec(command)
  if (m === null) return null
  const plain = (p: string): string => p.replace(/^["']|["']$/g, '').replace(/^\/([a-z])(?=\/|$)/i, (_, d: string) => `${d.toUpperCase()}:`)
  const under = (base: string, p: string): string => (/^(?:[A-Za-z]:|[\\/])/.test(p) ? p : `${base}\\${p}`)
  const moved = [...command.slice(0, m.index).matchAll(CD)].reduce((at, c) => under(at, plain(c[1] ?? '')), cwd)
  return m[1] === undefined ? moved : under(moved, plain(m[1]))
}

/** maskSecrets for a diff: each line is masked behind its +, - or space. */
export function maskDiff(diff: string): string {
  return diff
    .split('\n')
    .map(line => (/^[+\- ]/.test(line) ? `${line[0] ?? ''}${maskSecrets(line.slice(1))}` : maskSecrets(line)))
    .join('\n')
}

const DIFF_MAX = 20_000

export function watchPrompt(a: { hash: string; diff: string }): string {
  return `Claude, an AI coding assistant, has just made this commit in the folder you are in. Look for real problems only: bugs, lost data, security holes, secrets committed by mistake, work the commit message claims but the diff does not do. Style and taste do not count. You may read files to check; change nothing.

If you find no real problem, reply with exactly: NOTHING
Otherwise say what is wrong and where, in at most 8 short lines.

Commit ${a.hash}:

${cut(maskDiff(a.diff), DIFF_MAX)}`
}

export const isNothing = (reply: string): boolean => /^\W*nothing\W*$/i.test(reply)

const CONTEXT_EACH = 1200
const CONTEXT_ALL = 6000

/**
 * The person's recent conversation with Claude, for "+ context": the last 6 messages that
 * have text, each cut at 1,200 characters; past 6,000 in all, the oldest go first. Masked.
 */
export function contextBlock(msgs: readonly { role: string; text: string }[]): string {
  const lines = msgs
    .filter(m => (m.role === 'user' || m.role === 'assistant') && m.text.trim() !== '')
    .slice(-6)
    .map(m => `${m.role === 'user' ? 'Person' : 'Claude'}: ${cut(maskSecrets(m.text.trim()), CONTEXT_EACH)}`)
  const head = (n: number): string => `[Context: the person's recent conversation with Claude, the last ${n} messages, shortened]`
  while (lines.length > 1 && head(lines.length).length + lines.join('\n\n').length + 2 > CONTEXT_ALL) lines.shift()
  return `${head(lines.length)}\n\n${lines.join('\n\n')}`.slice(0, CONTEXT_ALL)
}

/** "Check Claude's answer": the person asks a guest to critique Claude's last reply. */
export function checkPrompt(a: { question: string; answer: string }): string {
  // After a compaction there may be no question of the person's left to quote.
  const asked = a.question.trim() === '' ? '' : `My question:\n${cut(maskSecrets(a.question.trim()), 1200)}\n\n`
  return `Claude just answered me. Check its answer: what's wrong or missing, and what you'd do differently. Be brief.

${asked}Claude's answer:
${cut(maskSecrets(a.answer.trim()), 6000)}`
}

/** → Claude: a guest's reply handed to Claude as a note it reads with the next message. */
export function sharedNote(a: { guest: GuestId; asked: string; reply: string }): string {
  const asked = (a.asked.trim().split('\n')[0] ?? '').slice(0, 120)
  return `The person shared ${SEAT_NAME[a.guest]}'s reply from the Council pane (asked: "${asked}"):\n\n${cut(a.reply.trim(), 8000)}`
}

/** /review: the guest looks at the repository's uncommitted changes itself, read-only. */
export const REVIEW_TEXT =
  'Review the uncommitted changes in this repository: run git status and git diff yourself (read-only). List bugs, risks and anything you would change, most important first, each with the file and line. Be brief; say so plainly if it all looks fine.'

/** A chat written out as markdown, for /save. */
export function chatMarkdown(guest: GuestId, entries: readonly { from: string; text: string; at: number }[], savedAt: string): string {
  const name = SEAT_NAME[guest]
  const who = (from: string): string => (from === 'person' ? 'You' : from === 'claude' ? 'Claude' : from === 'guest' ? name : 'Note')
  const parts = [`# Chat with ${name}`, '', `_saved ${savedAt}_`]
  for (const e of entries) parts.push('', `## ${who(e.from)}`, '', e.text.trim() || '(empty)')
  return `${parts.join('\n')}\n`
}

const askedByWords = (who: Speaker): string =>
  who === 'person' ? 'asked by the person (the human Claude works with)' : "asked by Claude, the AI assistant the person works with, on the person's behalf"

export function tableRecord(a: { question: string; cwd: string; startedAt: string; askedBy: Speaker; rounds: readonly (readonly SeatAnswer[])[] }): string {
  const by = a.askedBy === 'person' ? 'asked by you' : 'asked by Claude'
  const parts = [`# Roundtable: ${oneLine(a.question, 120)}`, '', `_${a.startedAt} · ${by} · ${a.rounds.length} ${a.rounds.length === 1 ? 'round' : 'rounds'} · ${a.cwd}_`, '', '## Question', '', a.question]
  a.rounds.forEach((round, i) => {
    parts.push('', `## Round ${i + 1}`)
    for (const s of round) parts.push('', `### ${SEAT_NAME[s.seat]}`, '', s.text.trim())
  })
  return `${parts.join('\n')}\n`
}

// ---------------------------------------------------------------- borrowed brain

export const BRAIN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    say: { type: 'string', description: 'What the agent says this step; when done, its final report.' },
    calls: {
      type: 'array',
      description: 'Tool calls for Claude Code to run now, in order. Empty when done.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          tool: { type: 'string', description: 'One of the listed tool names.' },
          input_json: { type: 'string', description: "The tool's input as a JSON object, written as a string." },
        },
        required: ['tool', 'input_json'],
      },
    },
    done: { type: 'boolean', description: 'True when the task is finished and say is the final report.' },
  },
  required: ['say', 'calls', 'done'],
} as const

export type BrainTool = { name: string; description: string; inputSchema: unknown }
export type ApiBlock = { type: string; [k: string]: unknown }
export type ApiMsg = { role: 'user' | 'assistant'; content: readonly ApiBlock[] | string }

const blockText = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map(b => {
        const o = obj(b)
        if (str(o.type) === 'text') return str(o.text)
        if (str(o.type) === 'image') return '[image]'
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}\n[… ${text.length - max} more characters cut]` : text)

/** The agent's conversation as plain text the guest reads, newest kept whole when it must be cut. */
export function renderTranscript(messages: readonly ApiMsg[], maxChars: number): string {
  const entries: string[] = []
  for (const m of messages) {
    const blocks: readonly ApiBlock[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content
    for (const b of blocks) {
      if (b.type === 'text') {
        const t = str(b.text).trim()
        if (t) entries.push(m.role === 'user' ? `[FROM CLAUDE, THE MAIN AGENT]\n${t}` : `[AGENT SAID]\n${t}`)
      } else if (b.type === 'tool_use') {
        entries.push(`[AGENT CALLED ${str(b.name)} · id ${str(b.id)}]\n${JSON.stringify(b.input ?? {})}`)
      } else if (b.type === 'tool_result') {
        const tag = b.is_error === true ? 'ERROR RESULT' : 'RESULT'
        entries.push(`[${tag} of ${str(b.tool_use_id)}]\n${clip(blockText(b.content), 8000)}`)
      }
    }
  }
  let total = entries.reduce((n, e) => n + e.length + 2, 0)
  // Cut the oldest entries after the task (entry 0) until it fits.
  for (let i = 1; i < entries.length - 1 && total > maxChars; i++) {
    const before = entries[i]?.length ?? 0
    const head = (entries[i] ?? '').split('\n')[0] ?? ''
    entries[i] = `${head}\n[older content cut to fit]`
    total -= before - (entries[i]?.length ?? 0)
  }
  return entries.join('\n\n')
}

export function brainPrompt(a: { guest: GuestId; instructions: string; cwd: string; tools: readonly BrainTool[]; transcript: string; step: number; maxSteps: number }): string {
  const tools = a.tools
    .map(t => `- ${t.name}: ${oneLine(t.description, 500)}\n  input schema: ${JSON.stringify(t.inputSchema ?? {})}`)
    .join('\n')
  const last = a.step >= a.maxSteps - 1 ? '\nThis is the last step you get: set done to true and give your final report now.\n' : ''
  return `You are the reasoning engine of a helper agent running inside Claude Code, on ${a.cwd}. You do not act yourself: do NOT run commands, read files, search or use any tool of your own. You only decide the agent's next move. Claude Code carries out the tool calls you choose, with the tools listed below, and shows you their results on the next step.

Who is who: Claude, the main AI assistant the person works with, started this helper for the person. Messages marked FROM CLAUDE are Claude's (not the person's), and your final report goes back to Claude, who passes on what matters.

# The agent's instructions
${a.instructions}

# Tools Claude Code will run for you
${tools}

# The conversation so far (step ${a.step + 1})
${a.transcript}

# Your reply
Reply with a JSON object only: {"say": string, "calls": [{"tool": string, "input_json": string}], "done": boolean}.
- To act: put one or more calls in "calls" (each "input_json" is the tool's input as a JSON object written as a string, matching its schema; use absolute paths) and a short "say" about what you are doing. Set "done" to false.
- When the task is finished: "calls" is [], "done" is true, and "say" is your final report for Claude, in plain words.
- Never invent results: wait for the tool results on the next step.${last}`
}

/**
 * A later step, in the same guest conversation as the first: only what is new
 * since its last move (the tool results), so the history is not sent again.
 */
export function brainFollowUp(a: { transcript: string; step: number; maxSteps: number }): string {
  const last = a.step >= a.maxSteps - 1 ? '\nThis is the last step you get: set done to true and give your final report now.' : ''
  return `Step ${a.step + 1} of at most ${a.maxSteps}. Claude Code ran your calls; here is what came back:

${a.transcript || '(nothing new)'}

Reply with the same JSON as before: {"say": string, "calls": [{"tool": string, "input_json": string}], "done": boolean}. Do not run anything yourself.${last}`
}

export type BrainMove = { say: string; calls: { tool: string; input: Record<string, unknown> }[]; done: boolean; problems: string[] }

function firstJsonObject(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try {
    return JSON.parse(t)
  } catch {
    const a = t.indexOf('{')
    const b = t.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1))
      } catch {
        return undefined
      }
    }
    return undefined
  }
}

/** The guest's reply as a move; anything it got wrong is named in `problems`, never thrown. */
export function parseBrainReply(structured: unknown, text: string, toolNames: ReadonlySet<string>): BrainMove {
  const raw = structured !== undefined && structured !== null ? structured : firstJsonObject(text)
  const o = obj(raw)
  if (raw === undefined || (o.say === undefined && o.calls === undefined)) {
    return { say: text.trim() || '(the guest gave no reply)', calls: [], done: true, problems: ['the reply was not the JSON asked for'] }
  }
  const problems: string[] = []
  const calls: BrainMove['calls'] = []
  for (const c of Array.isArray(o.calls) ? o.calls : []) {
    const co = obj(c)
    const tool = str(co.tool)
    if (!toolNames.has(tool)) {
      problems.push(`unknown tool "${tool}"`)
      continue
    }
    const input = typeof co.input_json === 'string' ? firstJsonObject(co.input_json) : co.input
    if (input === undefined || input === null || typeof input !== 'object' || Array.isArray(input)) {
      problems.push(`the input for ${tool} was not a JSON object`)
      continue
    }
    calls.push({ tool, input: input as Record<string, unknown> })
  }
  const done = calls.length === 0 ? true : o.done === true && calls.length === 0
  return { say: str(o.say), calls, done, problems }
}
