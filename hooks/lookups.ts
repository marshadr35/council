// Read-only lookups from the CLIs: plan limits, model lists, saved chats.
// None of them runs a model turn. What they return about the person's own history
// (chat titles) is drawn in the pane only: it never goes to Claude or to a guest.

import type { GuestId, LaneChat, PickItem, Usage, UsageWindow } from '../types'
import { SEAT_NAME, kTokens } from './parse'

/**
 * Asks Codex's app server one question. Run as `node -e CODEX_INFO_SCRIPT <codex.js> <mode>`,
 * mode `limits`, `models` or `chats`; prints one JSON line, `{ ok, result }` or `{ ok, error }`.
 * The app server stops when its input closes, and the mod can only hand a process all its
 * input at once, so this small client talks to it line by line instead.
 */
export const CODEX_INFO_SCRIPT = String.raw`
const { spawn } = require('child_process');
const codex = process.argv[1];
const mode = process.argv[2];
const CALLS = { limits: ['account/rateLimits/read', null], models: ['model/list', {}], chats: ['thread/list', { limit: 60, sortKey: 'updated_at', sourceKinds: ['cli', 'vscode', 'appServer', 'exec'] }] };
const call = CALLS[mode];
let child = null;
const done = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } finally { try { if (child) child.kill(); } catch (e) {} process.exit(0); } };
if (!call) done({ ok: false, error: 'unknown mode ' + mode });
const isScript = /\.(c|m)?js$/i.test(codex);
child = spawn(isScript ? process.execPath : codex, isScript ? [codex, 'app-server'] : ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
let buf = '';
child.on('error', (e) => done({ ok: false, error: String((e && e.message) || e) }));
child.on('exit', (code) => done({ ok: false, error: 'the app server stopped (code ' + code + ')' }));
child.stdout.on('data', (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let m;
    try { m = JSON.parse(line); } catch (e) { continue; }
    if (m.id === 0) {
      if (m.error) return done({ ok: false, error: 'initialize: ' + (m.error.message || JSON.stringify(m.error)) });
      child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
      child.stdin.write(JSON.stringify({ id: 1, method: call[0], params: call[1] }) + '\n');
    } else if (m.id === 1) {
      return m.error ? done({ ok: false, error: m.error.message || JSON.stringify(m.error) }) : done({ ok: true, result: m.result });
    }
  }
});
setTimeout(() => done({ ok: false, error: 'no answer in 15 s' }), 15000);
child.stdin.write(JSON.stringify({ id: 0, method: 'initialize', params: { clientInfo: { name: 'council', version: '0.5.0' } } }) + '\n');
`

export type CodexModel = { id: string; label: string; detail: string; isDefault: boolean; efforts: { value: string; detail: string }[] }
export type GeminiFamily = { id: string; label: string; efforts: string[] }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const toMs = (t: number): number => (t < 1e12 ? t * 1000 : t)
const firstLine = (s: string): string => s.trim().split(/\r?\n/)[0]?.trim() ?? ''
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const baseName = (p: string): string => p.split(/[\\/]/).filter(x => x !== '').at(-1) ?? ''

/** How long ago, or how long until: `12 m`, `5 h`, `3 d`. */
export function age(ms: number): string {
  const m = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  if (m < 60) return `${m} m`
  const h = Math.round(Math.abs(ms) / 3_600_000)
  if (h < 48) return `${h} h`
  return `${Math.round(Math.abs(ms) / 86_400_000)} d`
}

const WEEK: Pick<UsageWindow, 'label' | 'short'> = { label: 'This week', short: 'wk' }
const FIVE_HOURS: Pick<UsageWindow, 'label' | 'short'> = { label: '5 hours', short: '5h' }

// ---------------------------------------------------------------- Codex

/** `account/rateLimits/read`: the 5-hour and weekly windows, % used, and the plan's name. */
export function parseCodexLimits(result: unknown, now: number): Usage | null {
  const r = isObj(result) ? result.rateLimits : undefined
  if (!isObj(r)) return null
  const windows: UsageWindow[] = []
  for (const w of [r.primary, r.secondary]) {
    if (!isObj(w)) continue
    const used = num(w.usedPercent)
    if (used === null) continue
    const mins = num(w.windowDurationMins) ?? 0
    const resets = num(w.resetsAt)
    windows.push({ ...(mins >= 24 * 60 ? WEEK : FIVE_HOURS), usedPercent: Math.round(used), resetsAt: resets === null || resets <= 0 ? null : toMs(resets) })
  }
  if (windows.length === 0) return null
  const plan = str(r.planType)
  return { plan: plan === '' ? null : plan.charAt(0).toUpperCase() + plan.slice(1), windows, checkedAt: now }
}

/** `model/list`: the models Codex lists, hidden ones left out; `ultra` hands work to sub-agents, so it is left out too. */
export function parseCodexModels(result: unknown): CodexModel[] {
  const data = isObj(result) ? list(result.data) : []
  return data.filter(isObj).flatMap(m => {
    const id = str(m.id)
    if (id === '' || m.hidden === true) return []
    const efforts = list(m.supportedReasoningEfforts)
      .filter(isObj)
      .map(e => ({ value: str(e.reasoningEffort), detail: str(e.description) }))
      .filter(e => e.value !== '' && e.value !== 'ultra')
    return [{ id, label: str(m.displayName) || id, detail: str(m.description), isDefault: m.isDefault === true, efforts }]
  })
}

/** Council's own job runs (helpers, roundtable seats, borrowed brains): never offered to resume. */
const COUNCIL_JOB = /^(Task from (the person|Claude)|You are (GPT|Gemini|CommandCode|OpenCode|Kilo|Qwen|Muse|Copilot), one of \w+ seats|Round \d+ of \d+ of the roundtable|You are the reasoning engine of a helper agent|Your complete instructions are in the file)/
const COUNCIL_CHAT = /^\[How this conversation works\]/

/**
 * `thread/list`: the person's saved Codex chats, newest first, 15 of them; council chats keep the title council gave them.
 * `codex exec` runs are scripted one-shots, left out as Codex's own picker leaves them out, except council's lane chats.
 */
export function parseCodexChats(result: unknown, now: number, own: readonly LaneChat[]): PickItem[] {
  const data = isObj(result) ? list(result.data) : []
  return data
    .filter(isObj)
    .filter(t => {
      const preview = str(t.preview).trim()
      if (t.ephemeral === true || t.archived === true || (t.parentThreadId !== null && t.parentThreadId !== undefined)) return false
      if (COUNCIL_JOB.test(preview)) return false
      return str(t.source) !== 'exec' || COUNCIL_CHAT.test(preview)
    })
    .map(t => {
      const id = str(t.id)
      const preview = str(t.preview)
      const at = toMs(num(t.updatedAt) ?? num(t.createdAt) ?? 0)
      const title = own.find(o => o.id === id)?.title ?? (COUNCIL_CHAT.test(preview.trim()) ? 'Council chat' : str(t.name) || firstLine(preview) || 'Untitled')
      const folder = baseName(str(t.cwd))
      return { id, at, item: { value: id, label: clip(title, 60), detail: folder === '' ? age(now - at) : `${folder} · ${age(now - at)}`, isCurrent: false } }
    })
    .filter(x => x.id !== '')
    .sort((a, b) => b.at - a.at)
    .slice(0, 15)
    .map(x => x.item)
}

// ---------------------------------------------------------------- agy

/** `agy -p /usage --output-format json`: the Gemini group's 5-hour and weekly buckets, as % used. */
export function parseAgyUsage(stdout: string, now: number): Usage | null {
  let d: unknown
  try {
    d = JSON.parse(stdout.trim())
  } catch {
    return null
  }
  const data = isObj(d) && isObj(d.command) && isObj(d.command.data) ? d.command.data : null
  const group = list(data?.groups)
    .filter(isObj)
    .find(gr => /gemini/i.test(str(gr.name)))
  if (group === undefined) return null
  const windows = list(group.buckets)
    .filter(isObj)
    .flatMap((b): UsageWindow[] => {
      const left = num(b.remaining_fraction)
      if (left === null) return []
      const isWeek = /week/i.test(`${str(b.window)} ${str(b.id)} ${str(b.name)}`)
      const resets = Date.parse(str(b.reset_time))
      return [{ ...(isWeek ? WEEK : FIVE_HOURS), usedPercent: Math.round((1 - left) * 100), resetsAt: Number.isFinite(resets) && resets > 0 ? resets : null }]
    })
    .sort((a, b) => (a.short === b.short ? 0 : a.short === '5h' ? -1 : 1))
  return windows.length === 0 ? null : { plan: null, windows, checkedAt: now }
}

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

/** The level in `levels` closest to `level`, the lower one on a tie: xhigh on a low-to-high family drops to high. */
export function nearestLevel(level: string, levels: readonly string[]): string {
  const at = LEVELS.indexOf(level)
  let best = levels[0] ?? level
  for (const l of levels) {
    const d = Math.abs(LEVELS.indexOf(l) - at)
    const bestD = Math.abs(LEVELS.indexOf(best) - at)
    if (d < bestD || (d === bestD && LEVELS.indexOf(l) < LEVELS.indexOf(best))) best = l
  }
  return best
}

const GEMINI_ID = /^(gemini-[\w.-]+?)-(low|medium|high|xhigh|max)$/

/** `agy models`: the Gemini families (Neon, Carbon…) and the levels each has; agy's other vendors and orchestrators left out. */
export function parseAgyFamilies(stdout: string): GeminiFamily[] {
  const byId = new Map<string, GeminiFamily>()
  for (const line of stdout.split(/\r?\n/)) {
    const [rawId, rawLabel] = line.split('\t')
    const id = (rawId ?? '').trim()
    const m = GEMINI_ID.exec(id)
    if (m === null || id.includes('orchestrator')) continue
    const family = m[1] ?? ''
    const level = m[2] ?? ''
    const known = byId.get(family) ?? { id: family, label: (rawLabel ?? family).replace(/\s*\([^)]*\)\s*$/, '').trim() || family, efforts: [] }
    if (!known.efforts.includes(level)) known.efforts.push(level)
    byId.set(family, known)
  }
  return [...byId.values()].map(f => ({ ...f, efforts: [...f.efforts].sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b)) }))
}

const UUID_START = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `agy conversations list`: cut at the header's columns; chats still running are left out. */
export function parseAgyTable(stdout: string, now: number, own: readonly LaneChat[]): PickItem[] {
  const lines = stdout.split(/\r?\n/)
  const head = lines.findIndex(l => /^ID\s+SIZE\s+MODIFIED\s+STATUS\s+TITLE/.test(l))
  if (head < 0) return []
  const header = lines[head] ?? ''
  const at = (name: string): number => header.indexOf(name)
  const [sizeAt, modAt, statusAt, titleAt] = [at('SIZE'), at('MODIFIED'), at('STATUS'), at('TITLE')]
  const rows: { at: number; item: PickItem }[] = []
  for (const line of lines.slice(head + 1)) {
    const id = line.slice(0, sizeAt).trim()
    if (!UUID_START.test(id)) continue
    const status = line.slice(statusAt, titleAt).trim()
    if (/run|active|busy/i.test(status)) continue
    const modified = Date.parse(line.slice(modAt, statusAt).trim().replace(' ', 'T'))
    const when = Number.isFinite(modified) ? modified : now
    const title = own.find(o => o.id === id)?.title ?? (line.slice(titleAt).trim() || 'Untitled')
    rows.push({ at: when, item: { value: id, label: clip(title, 60), detail: age(now - when), isCurrent: false } })
  }
  return rows
    .sort((a, b) => b.at - a.at)
    .slice(0, 15)
    .map(r => r.item)
}

// ---------------------------------------------------------------- CommandCode

export type CmdcModel = { id: string; label: string; detail: string; isFree: boolean }

const CMDC_WORDS: Record<string, string> = { glm: 'GLM', gpt: 'GPT', subq: 'SubQ', deepseek: 'DeepSeek', minimax: 'MiniMax', mimo: 'MiMo', qwen: 'Qwen' }

/** `subquadratic/subq-savant-1.4:free` as a person says it: `SubQ Savant 1.4`. */
export function cmdcLabel(id: string): string {
  const name = (id.split('/').at(-1) ?? id).replace(/:free$/, '')
  return name
    .split('-')
    .filter(w => w !== '')
    .map(w => CMDC_WORDS[w.toLowerCase()] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

/** `cmdc --list-models`: an id, two or more spaces, what it is for. The free ones first, each group in its own order. */
export function parseCmdcModels(stdout: string): CmdcModel[] {
  const models = stdout.split(/\r?\n/).flatMap((line): CmdcModel[] => {
    const m = /^([a-z0-9][\w./:-]*-[\w./:-]*)\s{2,}(\S.*)$/i.exec(line)
    const id = m?.[1]
    if (id === undefined) return []
    const isFree = id.endsWith(':free')
    const about = (m?.[2] ?? '').trim().replace(/^FREE\s+/, '')
    return [{ id, label: cmdcLabel(id), detail: isFree ? `free · ${about}` : about, isFree }]
  })
  return [...models.filter(m => m.isFree), ...models.filter(m => !m.isFree)]
}

/** An effort no model has: CommandCode answers with the levels the model does have, and runs nothing. */
export const CMDC_LEVEL_PROBE = 'council-probe'

/** Its answer: the levels, none for a model without them, null when it said something else. */
export function parseCmdcLevels(output: string): string[] | null {
  const m = /Supported:\s*([a-z, ]+)/i.exec(output)
  if (m !== null) return (m[1] ?? '').split(',').map(w => w.trim().toLowerCase()).filter(w => w !== '')
  return /no adjustable reasoning effort/i.test(output) ? [] : null
}

/** CommandCode's own settings: its model, and the effort it keeps for each model. */
export function parseCmdcConfig(text: string): { model: string | null; efforts: Record<string, string> } {
  let d: unknown
  try {
    d = JSON.parse(text)
  } catch {
    d = null
  }
  const o = isObj(d) ? d : {}
  const efforts: Record<string, string> = {}
  for (const [id, level] of Object.entries(isObj(o.reasoningEffort) ? o.reasoningEffort : {})) if (typeof level === 'string') efforts[id] = level
  return { model: str(o.model) || null, efforts }
}

/**
 * CommandCode's saved chats: its newest 60 transcripts, and of each only the start, where the
 * folder and the first message are. Run as `node -e CMDC_CHATS_SCRIPT <projects folder>`.
 */
export const CMDC_CHATS_SCRIPT = String.raw`
const fs = require('fs'), path = require('path');
const root = process.argv[1];
const done = (o) => process.stdout.write(JSON.stringify(o) + '\n');
try {
  const files = [];
  for (const dir of fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : []) {
    if (!dir.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(root, dir.name))) {
      if (!f.endsWith('.jsonl') || f.endsWith('.checkpoints.jsonl')) continue;
      const p = path.join(root, dir.name, f);
      try { files.push({ p, at: fs.statSync(p).mtimeMs }); } catch (e) {}
    }
  }
  files.sort((a, b) => b.at - a.at);
  const chats = [];
  for (const f of files.slice(0, 60)) {
    const fd = fs.openSync(f.p, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    let id = '', cwd = '', first = '';
    for (const line of buf.toString('utf8', 0, n).split('\n')) {
      let o;
      try { o = JSON.parse(line); } catch (e) { continue; }
      if (o.type === 'session') { id = o.id || ''; cwd = o.cwd || ''; }
      else if (o.type === 'message' && o.message && o.message.role === 'user') {
        const c = o.message.content;
        first = typeof c === 'string' ? c : (Array.isArray(c) ? c : []).filter(b => b && b.type === 'text').map(b => b.text).join('\n');
        if (first) break;
      }
    }
    let name = '';
    try { const m = JSON.parse(fs.readFileSync(f.p.replace(/\.jsonl$/, '.meta.json'), 'utf8')); name = m.name || m.title || ''; } catch (e) {}
    if (id) chats.push({ id, cwd, at: f.at, name, first: first.slice(0, 400) });
  }
  done({ ok: true, result: chats });
} catch (e) { done({ ok: false, error: String((e && e.message) || e) }); }
`

/** Its chats for the picker, newest first, 15 of them, each with the folder it belongs to. */
export function parseCmdcChats(result: unknown, now: number, own: readonly LaneChat[]): { item: PickItem; folder: string }[] {
  return list(result)
    .filter(isObj)
    .filter(c => str(c.id) !== '' && str(c.first).trim() !== '' && !COUNCIL_JOB.test(str(c.first).trim()))
    .map(c => {
      const id = str(c.id)
      const first = str(c.first).trim()
      const at = num(c.at) ?? 0
      const title = own.find(o => o.id === id)?.title ?? (COUNCIL_CHAT.test(first) ? 'Council chat' : str(c.name) || firstLine(first) || 'Untitled')
      const folder = str(c.cwd)
      return { at, folder, item: { value: id, label: clip(title, 60), detail: `${baseName(folder)} · ${age(now - at)}`, isCurrent: false } }
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 15)
    .map(({ item, folder }) => ({ item, folder }))
}

// ---------------------------------------------------------------- drawing what came back

/** The lane's meter: the window nearest its limit, warning from 75% and error from 90%. */
export function meterOf(u: Usage): { text: string; color: 'inactive' | 'warning' | 'error' } {
  const w = u.windows.reduce<UsageWindow | undefined>((top, x) => (top === undefined || x.usedPercent > top.usedPercent ? x : top), undefined)
  if (w === undefined) return { text: '', color: 'inactive' }
  return { text: `${w.short} ${w.usedPercent}%`, color: w.usedPercent >= 90 ? 'error' : w.usedPercent >= 75 ? 'warning' : 'inactive' }
}

const BAR = 8

/** /usage's note in a lane: a title, a bar per window, this chat's tokens and the session's. */
export function usageLines(guest: GuestId, u: Usage | null, chatTokens: number, now: number, sessionTokens = 0): string[] {
  const bar = (pct: number): string => {
    const n = Math.min(BAR, Math.max(0, Math.round((pct / 100) * BAR)))
    return '█'.repeat(n) + '░'.repeat(BAR - n)
  }
  const title = u !== null && u.plan !== null ? `Usage · ${u.plan} plan` : `Usage · ${SEAT_NAME[guest]}`
  const rows = (u?.windows ?? []).map(w => `${w.label.padEnd(11)}${bar(w.usedPercent)}${`${w.usedPercent}%`.padStart(5)}${w.resetsAt === null ? '' : `  resets in ${age(w.resetsAt - now)}`}`)
  // No finished reply yet: no line, rather than "0 tokens".
  return [
    title,
    ...rows,
    ...(chatTokens > 0 ? [`${'This chat'.padEnd(11)}${kTokens(chatTokens)} tokens`] : []),
    ...(sessionTokens > 0 ? [`${'Session'.padEnd(11)}${kTokens(sessionTokens)} tokens`] : []),
  ]
}
