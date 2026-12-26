// The CLIs Council can seat: how each is found on Windows, macOS and Linux, how it is started
// and stopped there, and how the ones past the first three are asked and read.
// Nothing here touches `$`, so the tests drive it directly.

import type { GuestId } from '../types'
import { PID_HELLO, oneLine, shortCommand, shortPath } from './parse'
import type { GuestEvent, OtherId } from './parse'

// ---------------------------------------------------------------- who

/** The command each CLI answers to. */
export const BIN: Record<GuestId, string> = {
  gpt: 'codex',
  gemini: 'agy',
  commandcode: 'cmdc',
  opencode: 'opencode',
  kilo: 'kilo',
  qwen: 'qwen',
  muse: 'muse',
  copilot: 'copilot',
}

/** Why an agent can't run here, with where to get it. */
export const NOT_FOUND: Record<GuestId, string> = {
  gpt: 'the Codex CLI was not found (npm i -g @openai/codex)',
  gemini: 'the agy CLI was not found',
  commandcode: 'the CommandCode CLI was not found (npm i -g command-code)',
  opencode: 'the OpenCode CLI was not found (opencode.ai)',
  kilo: 'the Kilo CLI was not found (npm i -g @kilocode/cli)',
  qwen: 'the Qwen Code CLI was not found (npm i -g @qwen-code/qwen-code)',
  muse: 'the Muse Code CLI was not found (dev.meta.ai/docs/muse-code)',
  copilot: 'the Copilot CLI was not found (npm i -g @github/copilot)',
}

// ---------------------------------------------------------------- paths

const isWindowsPath = (p: string): boolean => /^[a-z]:/i.test(p) || p.includes('\\')

/** A path under `base`, in the way `base` itself is written. */
export function under(base: string, ...parts: readonly string[]): string {
  const sep = isWindowsPath(base) ? '\\' : '/'
  return [base.replace(/[\\/]+$/, ''), ...parts].join(sep)
}

/** The same folder, however it is written. Letter case tells folders apart except on Windows. */
export function samePath(a: string, b: string): boolean {
  const plain = (p: string): string => {
    const one = p.replace(/[\\/]+/g, '/').replace(/(.)\/$/, '$1')
    return isWindowsPath(p) ? one.toLowerCase() : one
  }
  return plain(a) === plain(b)
}

/** `C:\a\b\..\c` as `C:\a\c`. */
function tidy(path: string): string {
  const out: string[] = []
  for (const part of path.split(/[\\/]+/)) {
    if (part === '..') out.pop()
    else if (part !== '.') out.push(part)
  }
  return out.join('\\')
}

const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, '')

// ---------------------------------------------------------------- finding them on Windows

/**
 * `where` with every name at once. `$PATH:` keeps it to the PATH: a bare name is looked for in
 * the current folder first, so a project could plant its own `codex.cmd` and have it run.
 */
export const whereArgv = (names: readonly string[]): string[] => ['where', ...names.map(n => `$PATH:${n}`)]

/** What `where` found: for each name, the first file Windows can start. */
export function parseWhere(stdout: string, names: readonly string[]): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of stdout.split(/\r?\n/).map(l => l.trim())) {
    const file = /([^\\/]+)\.(?:exe|cmd|bat)$/i.exec(line)?.[1]?.toLowerCase()
    const name = names.find(n => n.toLowerCase() === file)
    if (name !== undefined && !found.has(name)) found.set(name, line)
  }
  return found
}

/**
 * What a `.cmd` launcher really starts, so the CLI runs with no shell in between: npm's and pnpm's
 * shims, and small wrappers that `call` another one. `node` stands for whichever node is on the PATH.
 */
export function shimTarget(text: string, file: string): { argv: string[] } | { call: string } | null {
  const here = folderOf(file)
  const vars = new Map<string, string>()
  const fill = (s: string): string => {
    let out = s.replace(/%~dp0|%dp0%/gi, `${here}\\`)
    for (const [k, v] of vars) out = out.replaceAll(`%${k}%`, v)
    return out
  }
  let last: string | undefined
  for (const line of text.split(/\r?\n/)) {
    const set = /^\s*@?set\s+"([A-Za-z]\w*)=([^"]*)"/i.exec(line)
    if (set?.[1] !== undefined && !/^(?:dp0|_prog)$/i.test(set[1])) vars.set(set[1], fill(set[2] ?? ''))
    if (line.includes('%*')) last = line
  }
  if (last === undefined) return null
  const command = (last.split(/\s&\s/).at(-1) ?? '').replace(/^\s*@/, '').replace(/%\*.*$/, '')
  const words = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2] ?? '')
  const isCall = words[0]?.toLowerCase() === 'call'
  const argv = (isCall ? words.slice(1) : words).map(w => (w === '%_prog%' || /^node(?:\.exe)?$/i.test(w) ? 'node' : /[\\/]/.test(fill(w)) ? tidy(fill(w)) : w))
  const head = argv[0]
  if (head === undefined || argv.some(w => w.includes('%'))) return null
  return isCall ? { call: head } : { argv }
}

// ---------------------------------------------------------------- finding them on macOS and Linux

/**
 * Prints `PATH <it>` and then `<name> <file>` for each name found. An app started from the desktop
 * often has a shorter PATH than the person's terminal, so the usual install folders are added.
 */
export const FIND_SCRIPT = String.raw`PATH="$PATH:$HOME/.local/bin:$HOME/bin:$HOME/.opencode/bin:$HOME/.bun/bin:$HOME/.volta/bin:$HOME/.npm-global/bin:$HOME/.local/share/pnpm:$HOME/Library/pnpm:/opt/homebrew/bin:/usr/local/bin:/home/linuxbrew/.linuxbrew/bin:$HOME/.local/share/mise/shims:$HOME/.asdf/shims"
for d in "$HOME"/.nvm/versions/node/*/bin "$HOME"/.local/share/fnm/node-versions/*/installation/bin; do
  if [ -d "$d" ]; then PATH="$PATH:$d"; fi
done
export PATH
printf 'PATH %s\n' "$PATH"
for n in "$@"; do
  p=$(command -v "$n" 2>/dev/null) || continue
  case "$p" in /*) printf '%s %s\n' "$n" "$p" ;; esac
done
exit 0`

export const findArgv = (names: readonly string[]): string[] => ['/bin/sh', '-c', FIND_SCRIPT, 'council', ...names]

export function parseFind(stdout: string, names: readonly string[]): { path: string | null; found: Map<string, string> } {
  const found = new Map<string, string>()
  let path: string | null = null
  for (const line of stdout.split('\n')) {
    const at = line.indexOf(' ')
    if (at < 0) continue
    const [name, rest] = [line.slice(0, at), line.slice(at + 1)]
    if (name === 'PATH' && path === null) path = rest
    else if (names.includes(name) && rest.startsWith('/') && !found.has(name)) found.set(name, rest)
  }
  return { path, found }
}

// ---------------------------------------------------------------- starting and stopping

/** Names its own process, then becomes the CLI: the number stays the CLI's. */
export const SH_HELLO = `printf '{"type":"council","pid":%s}\\n' "$$"; exec "$0" "$@"`

/** The same on Windows, where a program can't become another: node names itself, starts the CLI with the same input and output, and ends as it ends. */
export const NODE_HELLO = `console.log(JSON.stringify({type:'council',pid:process.pid}));const c=require('child_process').spawn(process.argv[1],process.argv.slice(2),{stdio:'inherit',windowsHide:true});c.on('error',e=>{console.error(String(e));process.exit(127)});c.on('exit',n=>process.exit(n===null?1:n))`

const isNode = (file: string): boolean => /(?:^|[\\/])node(?:\.exe)?$/i.test(file)

/**
 * A run whose first line of output says which process it is, so Stop can end what it started too.
 * `node` is the node found here, null when there is none.
 */
export function withHello(argv: readonly string[], node: string | null, isWindows: boolean): string[] {
  const [head, script, ...rest] = argv
  if (head === undefined || argv.includes(PID_HELLO)) return [...argv]
  if (!isWindows) return ['/bin/sh', '-c', SH_HELLO, ...argv]
  if (isNode(head) && script !== undefined) return [head, '--import', PID_HELLO, script, ...rest]
  return node === null ? [...argv] : [node, '-e', NODE_HELLO, ...argv]
}

// `-o pid= -o ppid=` apart: BSD's ps reads `pid=,ppid=` as one column with an odd heading.
const KILL_TREE = String.raw`t() { for c in $(ps -A -o pid= -o ppid= | awk -v p="$1" '$2 == p { print $1 }'); do t "$c"; done; kill -TERM "$1" 2>/dev/null; }; t "$1"`

/** Ends a process and everything it started. */
export const killArgv = (pid: number, isWindows: boolean): string[] =>
  isWindows ? ['taskkill', '/PID', String(pid), '/T', '/F'] : ['/bin/sh', '-c', KILL_TREE, 'council', String(pid)]

// ---------------------------------------------------------------- the picture on the clipboard

/** xclip hands over text, too, when asked for a picture: only a real one is kept. */
const KEEP_PNG = String.raw`[ "$(head -c 4 "$2" 2>/dev/null | tail -c 3)" = PNG ] || { rm -f "$2"; exit 2; }`

/** Exit 2: no picture there. Exit 3: nothing here can read the clipboard. */
const MAC_SHOT = String.raw`mkdir -p "$1" && find "$1" -name 'shot-*.png' -mtime +0 -delete
osascript -e 'on run argv' -e 'set png to the clipboard as «class PNGf»' -e 'set f to open for access POSIX file (item 1 of argv) with write permission' -e 'write png to f' -e 'close access f' -e 'end run' "$2" >/dev/null 2>&1
${KEEP_PNG}`

const LINUX_SHOT = String.raw`mkdir -p "$1" && find "$1" -name 'shot-*.png' -mtime +0 -delete
if [ -n "$WAYLAND_DISPLAY" ] && command -v wl-paste >/dev/null 2>&1; then wl-paste --type image/png > "$2" 2>/dev/null
elif command -v xclip >/dev/null 2>&1; then xclip -selection clipboard -t image/png -o > "$2" 2>/dev/null
else exit 3; fi
${KEEP_PNG}`

export function shotArgv(platform: 'windows' | 'macos' | 'linux', dir: string, path: string): string[] {
  if (platform !== 'windows') return ['/bin/sh', '-c', platform === 'macos' ? MAC_SHOT : LINUX_SHOT, 'council', dir, path]
  const q = (p: string): string => `'${p.replace(/'/g, "''")}'`
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    '$i = [System.Windows.Forms.Clipboard]::GetImage()',
    'if (-not $i) { exit 2 }',
    `New-Item -ItemType Directory -Force -Path ${q(dir)} | Out-Null`,
    // Earlier days' pictures are not kept.
    `Get-ChildItem ${q(dir)} -Filter 'shot-*.png' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item`,
    `$i.Save(${q(path)}, [System.Drawing.Imaging.ImageFormat]::Png)`,
  ].join('; ')
  return ['powershell.exe', '-NoProfile', '-STA', '-Command', script]
}

/** Why no picture was attached, by the script's exit code. */
export function shotTrouble(platform: 'windows' | 'macos' | 'linux', exitCode: number | null): string {
  if (exitCode === 3) return 'Install wl-clipboard or xclip to attach pictures from the clipboard'
  if (exitCode !== 2) return 'Could not read the clipboard'
  const how = { windows: 'press Win+Shift+S first', macos: 'press Ctrl+Shift+Cmd+4 first', linux: 'copy a screenshot first' }[platform]
  return `No picture on the clipboard: ${how}`
}

// ---------------------------------------------------------------- asking them

export type OtherRequest = {
  guest: OtherId
  prompt: string
  threadId: string | null
  effort: string | null
  model: string | null
  image: string | null
  /** A folder it may read besides its own. */
  addDir: string | null
  /** The prompt saved as a file, when it is too long for a command line. */
  promptFile: string | null
  /** OpenCode before 2 has other flags and permission names. */
  isOpencode1: boolean
}

/** Nothing may be edited or run, whatever the person's own settings allow. */
const DENY_V1 = JSON.stringify({ permission: { edit: 'deny', bash: 'deny', task: 'deny' } })
const DENY_V2 = JSON.stringify({ permissions: ['edit', 'shell', 'subagent'].map(action => ({ action, resource: '*', effect: 'deny' })) })

const QWEN_BARRED = ['write_file', 'edit', 'notebook_edit', 'run_shell_command']

/** The CLIs that take their prompt on the command line, where Windows caps its length. */
export const takesPromptInArgv = (guest: GuestId): boolean => guest === 'gemini' || guest === 'muse' || guest === 'copilot'

/** One read-only question: the command after `prefix`, its input and what it adds to the environment. */
export function otherArgv(prefix: readonly string[], r: OtherRequest): { argv: string[]; input: string | undefined; env: Record<string, string> } {
  const withPicture = r.image === null ? r.prompt : `${r.prompt}\n\n[A screenshot is attached as an image file: ${r.image}. Open it and look at it before answering.]`
  switch (r.guest) {
    case 'opencode':
    case 'kilo': {
      const isV1 = r.guest === 'kilo' || r.isOpencode1
      // `--standalone`: a server of its own, so these rules hold in it and it ends with the run.
      const argv = [...prefix, 'run', '--format', 'json', ...(isV1 ? [] : ['--standalone']), '--agent', r.guest === 'kilo' ? 'ask' : 'plan']
      if (r.threadId !== null) argv.push('--session', r.threadId)
      if (r.model !== null) argv.push('--model', r.model)
      if (r.image !== null) argv.push('--file', r.image)
      return { argv, input: r.prompt, env: { [r.guest === 'kilo' ? 'KILO_CONFIG_CONTENT' : 'OPENCODE_CONFIG_CONTENT']: isV1 ? DENY_V1 : DENY_V2 } }
    }
    case 'qwen': {
      const argv = [...prefix, '--output-format', 'stream-json', '--include-partial-messages', '--approval-mode', 'plan', ...QWEN_BARRED.flatMap(t => ['--exclude-tools', t])]
      if (r.threadId !== null) argv.push('--resume', r.threadId)
      if (r.model !== null) argv.push('--model', r.model)
      for (const dir of [r.addDir, r.image === null ? null : folderOf(r.image)]) if (dir !== null) argv.push('--add-dir', dir)
      return { argv, input: withPicture, env: {} }
    }
    case 'muse': {
      // Its approvals stay on: they are all that stands before an MCP tool of the person's.
      const argv = [...prefix, 'exec', '--json', '--disable-write', '--disable-shell', '--disable-request-user-input']
      if (r.threadId !== null) argv.push('--session-id', r.threadId)
      if (r.model !== null) argv.push('--model', r.model)
      if (r.effort !== null) argv.push('--reasoning-effort', r.effort)
      if (r.image !== null) argv.push('--image', r.image)
      argv.push(...(r.promptFile !== null ? ['--prompt-file', r.promptFile] : [r.prompt]))
      return { argv, input: undefined, env: {} }
    }
    case 'copilot': {
      // Only the reading tools exist for it, and the two kinds that change things are denied besides.
      const argv = [...prefix, '--output-format', 'json', '--no-ask-user', '--no-auto-update', '--no-color', '--available-tools=view,grep,glob', '--deny-tool=write', '--deny-tool=shell']
      if (r.threadId !== null) argv.push(`--resume=${r.threadId}`)
      if (r.model !== null) argv.push(`--model=${r.model}`)
      if (r.effort !== null) argv.push(`--effort=${r.effort}`)
      if (r.addDir !== null) argv.push(`--add-dir=${r.addDir}`)
      if (r.promptFile !== null) argv.push(`--add-dir=${folderOf(r.promptFile)}`)
      if (r.image !== null) argv.push('--attachment', r.image)
      argv.push('-p', r.promptFile === null ? r.prompt : `Your complete instructions are in the file ${r.promptFile}. Read that one file first, then follow what it says exactly.`)
      return { argv, input: undefined, env: {} }
    }
  }
}

/** The effort levels a CLI takes as they are; the rest set effort in their own settings. */
export const OTHER_EFFORTS: Record<OtherId, readonly string[]> = {
  opencode: [],
  kilo: [],
  qwen: [],
  muse: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
  copilot: ['low', 'medium', 'high', 'xhigh', 'max'],
}

/** `opencode models` and `kilo models`: `provider/model` a line; the free ones first, each group in its own order. */
export function parseOtherModels(stdout: string): { id: string; detail: string }[] {
  const models = stdout
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => /^[a-z0-9][\w.-]*\/[~\w][\w./:@~-]*$/i.test(l))
    .map(id => ({ id, isFree: /[-:]free$/i.test(id), provider: id.split('/')[0] ?? '' }))
  return [...models.filter(m => m.isFree), ...models.filter(m => !m.isFree)].map(m => ({ id: m.id, detail: m.isFree ? `free · ${m.provider}` : m.provider }))
}

// ---------------------------------------------------------------- reading them

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Tool names, whichever CLI they come from, as a person says what was done. */
const VERB: Record<string, string> = {
  read: 'read',
  read_file: 'read',
  view: 'read',
  list: 'listed',
  list_directory: 'listed',
  glob: 'looked for',
  grep: 'searched for',
  grep_search: 'searched for',
  search: 'searched for',
  webfetch: 'read',
  web_fetch: 'read',
  websearch: 'searched the web for',
  web_search: 'searched the web for',
  bash: 'ran',
  shell: 'ran',
  run_shell_command: 'ran',
  write: 'wrote',
  write_file: 'wrote',
  create: 'wrote',
  edit: 'edited',
  edit_file: 'edited',
  patch: 'edited',
}

/** `read …/src/main.ts`: a tool call from its name and what it was given. */
function toolText(name: string, input: Obj): string {
  const command = str(input.command)
  const path = str(input.file_path) || str(input.filePath) || str(input.path)
  const said = str(input.pattern) || str(input.query) || str(input.url)
  const about = command !== '' ? shortCommand(command) : said !== '' ? oneLine(said, 70) : path !== '' ? oneLine(shortPath(path), 80) : ''
  return `${VERB[name] ?? (name.replace(/_/g, ' ') || 'used a tool')}${about === '' ? '' : ` ${about}`}`
}

type Reader = (o: Obj) => GuestEvent[]

/** The chat's id, told once. */
function once(): (id: string) => GuestEvent[] {
  let told = ''
  return id => {
    if (id === '' || id === told) return []
    told = id
    return [{ kind: 'thread', id }]
  }
}

const used = (input: number, output: number): GuestEvent[] => (input + output > 0 ? [{ kind: 'usage', input, output }] : [])

/** `opencode run --format json`, and Kilo, which is built on it. */
export function opencodeReader(): Reader {
  const thread = once()
  return o => {
    const part = obj(o.part)
    const events = thread(str(o.sessionID))
    switch (str(o.type)) {
      case 'text':
        return str(part.text).trim() === '' ? events : [...events, { kind: 'say', text: str(part.text).trim() }]
      case 'tool_use': {
        const state = obj(part.state)
        return [...events, { kind: 'action', text: toolText(str(part.tool), obj(state.input)), phase: str(state.status) === 'error' ? 'failed' : 'done' }]
      }
      case 'step_finish': {
        const t = obj(part.tokens)
        const cache = obj(t.cache)
        return [...events, ...used(num(t.input) + num(cache.read) + num(cache.write), num(t.output) + num(t.reasoning))]
      }
      case 'error': {
        const e = obj(o.error)
        return [...events, { kind: 'error', text: str(obj(e.data).message) || str(e.message) || str(e.name) || 'the run failed' }]
      }
      default:
        return events
    }
  }
}

/** `qwen --output-format stream-json`: a tool's end names only its call, so the calls are remembered. */
export function qwenReader(): Reader {
  const thread = once()
  const calls = new Map<string, string>()
  let message = 0
  return o => {
    const events = thread(str(o.session_id))
    // What its sub-agents say is not its answer.
    if (typeof o.parent_tool_use_id === 'string') return events
    switch (str(o.type)) {
      case 'stream_event': {
        const e = obj(o.event)
        if (str(e.type) === 'message_start') message += 1
        const delta = obj(e.delta)
        return str(e.type) === 'content_block_delta' && str(delta.type) === 'text_delta' && str(delta.text) !== '' ? [...events, { kind: 'delta', key: `m${message}`, text: str(delta.text) }] : events
      }
      case 'assistant':
        for (const b of list(obj(o.message).content).map(obj)) {
          if (str(b.type) === 'text' && str(b.text).trim() !== '') events.push({ kind: 'say', text: str(b.text).trim() })
          if (str(b.type) !== 'tool_use') continue
          const text = toolText(str(b.name), obj(b.input))
          calls.set(str(b.id), text)
          events.push({ kind: 'action', text, phase: 'start' })
        }
        return events
      case 'user':
        for (const b of list(obj(o.message).content).map(obj)) {
          const text = calls.get(str(b.tool_use_id))
          if (str(b.type) === 'tool_result' && text !== undefined) events.push({ kind: 'action', text, phase: b.is_error === true ? 'failed' : 'done' })
        }
        return events
      case 'result': {
        const u = obj(o.usage)
        events.push(...used(num(u.input_tokens), num(u.output_tokens)))
        if (o.is_error === true || str(o.subtype) !== 'success') return [...events, { kind: 'error', text: str(obj(o.error).message) || str(o.result) || `Qwen ended: ${str(o.subtype) || 'unknown'}` }]
        return [...events, { kind: 'result', text: str(o.result), structured: undefined }]
      }
      default:
        return events
    }
  }
}

/** `muse exec --json`: a journal of records, each with its kind and what it carries. */
export function museReader(): Reader {
  const thread = once()
  return o => {
    const stream = obj(o.stream)
    const events = str(stream.kind) === 'session' ? thread(str(stream.id)) : []
    const p = obj(o.payload)
    const type = str(o.payload_type)
    if (type === 'run.output.delta') return str(p.text) === '' ? events : [...events, { kind: 'delta', key: 'answer', text: str(p.text) }]
    if (type === 'tool.result') {
      const facts = obj(p.correlation_facts)
      const name = str(facts.tool_name)
      // A record of what was read names the file only in its text: "Read text file `a.txt`."
      const path = str(obj(p.edit_facts).path) || (/`([^`\n]+)`/.exec(str(p.text).split('\n')[0] ?? '')?.[1] ?? '')
      return [...events, { kind: 'action', text: toolText(name, { path }), phase: /^(?:success|completed)$/.test(str(facts.outcome)) ? 'done' : 'failed' }]
    }
    if (type === 'run.usage') {
      const models = list(p.models).map(obj)
      return [...events, ...used(models.reduce((n, m) => n + num(m.input_tokens), 0), models.reduce((n, m) => n + num(m.output_tokens), 0))]
    }
    if (type === 'run.terminal.completed') return [...events, { kind: 'result', text: str(p.text), structured: undefined }]
    if (type.startsWith('run.terminal.')) return [...events, { kind: 'error', text: str(p.text) || str(p.reason) || `Muse ended: ${type.slice('run.terminal.'.length)}` }]
    return events
  }
}

/** `copilot -p … --output-format json`: the chat's id comes only with the last line. */
export function copilotReader(): Reader {
  const thread = once()
  const calls = new Map<string, string>()
  let total: GuestEvent[] = []
  return o => {
    const d = obj(o.data)
    switch (str(o.type)) {
      case 'assistant.message_delta':
        return str(d.deltaContent) === '' ? [] : [{ kind: 'delta', key: str(d.messageId), text: str(d.deltaContent) }]
      case 'assistant.message':
        return str(d.content).trim() === '' ? [] : [{ kind: 'say', text: str(d.content).trim() }]
      case 'tool.execution_start': {
        const text = toolText(str(d.toolName), obj(d.arguments))
        calls.set(str(d.toolCallId), text)
        return [{ kind: 'action', text, phase: 'start' }]
      }
      case 'tool.execution_complete': {
        const text = calls.get(str(d.toolCallId))
        return text === undefined ? [] : [{ kind: 'action', text, phase: d.success === false ? 'failed' : 'done' }]
      }
      case 'session.usage_checkpoint': {
        // A running total, so only the last one counts.
        const t = obj(obj(d.accountingSnapshot).tokenDetails)
        const of = (name: string): number => num(obj(t[name]).tokenCount)
        total = used(of('input') + of('cache_read') + of('cache_write'), of('output'))
        return []
      }
      case 'session.error':
        return [{ kind: 'error', text: str(d.message) || 'Copilot hit an error' }]
      case 'result':
        return [...total, ...thread(str(o.sessionId))]
      default:
        return []
    }
  }
}

export const readerOf = (guest: OtherId): Reader => (guest === 'qwen' ? qwenReader() : guest === 'muse' ? museReader() : guest === 'copilot' ? copilotReader() : opencodeReader())
