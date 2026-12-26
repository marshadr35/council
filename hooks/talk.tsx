// The Talk tab: a lane per agent in the line-up, stacked (side by side when wide), one prompt below them.
// Pure views over TalkState: every change the person makes goes out through TalkActs.

import type { Elements, RenderChildren, RenderElement } from 'claude-code'

import type { Auto, ChatEntry, Chats, ChatSettings, FolderAsk, GuestId, PickItem, PickKind, Picker, Target, Usage } from '../types'
import { cmdcLabel, meterOf } from './lookups'
import { CLI_NAME, GUEST_NAME, SEAT_COLOR, SEAT_NAME, SHORT_NAME, TINY_NAME, andList, filled as filledIn, geminiChoice, isOther, kTokens, mmss, oneLine, perGuest } from './parse'

export type UI = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Input' | 'Markdown'>

export type TalkState = {
  /** Who is in, in drawing order: one lane each. */
  members: readonly GuestId[]
  autos: Record<GuestId, Auto>
  /** CommandCode asking to work by itself in a folder. */
  folderAsk: FolderAsk | null
  chats: Chats
  now: number
  to: Target
  withContext: boolean
  /** A screenshot waits to ride on the next message. */
  hasShot: boolean
  /** /watch is on. */
  isWatching: boolean
  /** What the field is drawn holding (set on a send or a menu fill), and what the person has typed into it since. */
  draft: string
  typed: string
  scroll: Record<GuestId, number>
  folds: Record<string, boolean>
  pickers: Record<GuestId, Picker | null>
  usage: Record<GuestId, Usage | null>
  settings: ChatSettings
  /** Each CLI's own model and effort, read from its settings: what runs when none is chosen. */
  models: Record<GuestId, string | null>
  efforts: Record<GuestId, string | null>
  /** Why a CLI can't run here, or null when it can. */
  missing: Record<GuestId, string | null>
  /** Jobs running on the Work tab. */
  busyJobs: number
}

export type TalkActs = {
  submit(v: string): void
  input(v: string): void
  setTo(t: Target): void
  toggleContext(): void
  shot(): void
  check(): void
  toClaude(g: GuestId, id: string): void
  pass(g: GuestId, id: string, to: GuestId): void
  copy(g: GuestId, id: string): void
  retry(g: GuestId, id: string): void
  fold(id: string): void
  newest(g: GuestId): void
  open(g: GuestId, what: PickKind | 'usage' | 'new'): void
  pick(g: GuestId, value: string): void
  cancelPick(g: GuestId): void
  pickPage(g: GuestId, start: number): void
  menu(name: string): void
  /** The auto switch in a lane's border, and its Stop while it is on. */
  auto(g: GuestId): void
  stop(g: GuestId): void
  allowFolder(isAllowed: boolean): void
}

/** Where a lane's log sat in the drawing, in body rows and columns, for the wheel. */
export type LaneBox = { guest: GuestId; top: number; bottom: number; left: number; right: number; rows: number }

const SPIN = ['·', '✢', '*', '✶', '✻', '✽']
const DOT = '●'
/** The band behind the person's messages, as the lab drew it. */
const BAND = '#262626'
/** The shared prompt: its two borders, the To chips and the input. */
export const PROMPT_ROWS = 4
const MARKS = new Set(['✓', '✗', '›', '↻'])

const spin = (now: number): string => SPIN[Math.floor(now / 1000) % SPIN.length] ?? '·'
/** Who a lane's reply can be passed to: everyone else in. */
export const othersOf = (guest: GuestId, members: readonly GuestId[]): GuestId[] => members.filter(id => id !== guest)
/** 0.8's line-up, whose drawing stays as it was. */
const isClassic = (members: readonly GuestId[]): boolean => members.length === 2 && members[0] === 'gpt' && members[1] === 'gemini'
/** Whether a lane's border offers auto: always with CommandCode in, or once it is on. /auto works either way. */
export const showsAuto = (guest: GuestId, s: Pick<TalkState, 'members' | 'autos'>): boolean => s.autos[guest].isOn || !isClassic(s.members)
/** Two lanes want 50 columns each to sit side by side; three make do with 44. */
export const isSideBySide = (width: number, lanes: number): boolean => lanes > 1 && width >= (lanes === 2 ? 100 : 132)
const stripMark = (line: string): string => (MARKS.has(line.slice(0, 1)) ? line.slice(1).trim() : line)
const titleCase = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1)
/** `text` cut to `max` columns with `…`: rows inside a Button are cut here, as they do not truncate themselves. */
const clip = (text: string, max: number): string => (text.length <= max ? text : max <= 1 ? '' : `${text.slice(0, max - 1)}…`)

/** About how many rows `text` takes at `width` columns. */
const rowsOf = (text: string, width: number): number => text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(10, width))), 0)

/** The first lines of a reply that fit `rows`, and how many rows are left out. */
export function fold(text: string, rows: number, width: number): { text: string; more: number } {
  const total = rowsOf(text, width)
  if (total <= rows) return { text, more: 0 }
  const keep: string[] = []
  let used = 0
  for (const line of text.split('\n')) {
    const r = Math.max(1, Math.ceil(line.length / Math.max(10, width)))
    if (used + r > rows - 1) {
      const room = (rows - 1 - used) * width - 1
      if (room > 12) {
        let cut = line.slice(0, room).trimEnd()
        // A cut through `code` or **bold** closes it, so the rest still reads.
        if ((cut.match(/`/g) ?? []).length % 2 === 1) cut += '`'
        if ((cut.match(/\*\*/g) ?? []).length % 2 === 1) cut += '**'
        keep.push(`${cut}…`)
        used = rows - 1
      }
      break
    }
    keep.push(line)
    used += r
  }
  while (keep.length > 0 && (keep[keep.length - 1] ?? '').trim() === '') keep.pop()
  return { text: keep.join('\n'), more: Math.max(1, total - used) }
}

/** Rows an empty lane keeps beside a busy one: its borders and a two-line tip. */
const EMPTY_LANE = 5

/**
 * Rows each lane gets: an empty lane beside a busy one keeps 5 and the busy one takes the rest;
 * otherwise equal for Both, about two-thirds for the one To names, the other never under 6 (3 when space is short).
 */
export function laneHeights(rows: number, to: Target, menuRows: number, filled: Pick<Record<GuestId, boolean>, 'gpt' | 'gemini'> = { gpt: true, gemini: true }): { gpt: number; gemini: number } {
  const total = Math.max(6, rows - menuRows)
  if (filled.gpt !== filled.gemini && total >= EMPTY_LANE * 3) {
    return filled.gpt ? { gpt: total - EMPTY_LANE, gemini: EMPTY_LANE } : { gpt: EMPTY_LANE, gemini: total - EMPTY_LANE }
  }
  if (to === 'both') return { gpt: Math.ceil(total / 2), gemini: Math.floor(total / 2) }
  const least = total >= 30 ? 6 : 3
  const mine = Math.min(total - least, Math.round((total * 2) / 3))
  return to === 'gpt' ? { gpt: mine, gemini: total - mine } : { gpt: total - mine, gemini: mine }
}

/**
 * The same for any line-up, in its drawing order. Two lanes follow `laneHeights`. Three: lanes with
 * nothing in them keep 5 rows beside busy ones; To's lane gets about half of what the rest share.
 */
export function heightsOf(members: readonly GuestId[], rows: number, to: Target, menuRows: number, busy: Record<GuestId, boolean>): Record<GuestId, number> {
  const out = perGuest(() => 0)
  const [a, b] = members
  if (a === undefined) return out
  if (b === undefined) return { ...out, [a]: Math.max(6, rows - menuRows) }
  if (members.length === 2) {
    const two = laneHeights(rows, to === 'both' ? 'both' : to === a ? 'gpt' : 'gemini', menuRows, filledIn({ gpt: busy[a], gemini: busy[b] }, false))
    return { ...out, [a]: two.gpt, [b]: two.gemini }
  }
  const least = 3
  const total = Math.max(least * members.length, rows - menuRows)
  const quiet = members.filter(id => !busy[id])
  const shrinks = quiet.length > 0 && quiet.length < members.length && total >= EMPTY_LANE * (members.length + 2)
  if (shrinks) for (const id of quiet) out[id] = EMPTY_LANE
  const open = shrinks ? members.filter(id => busy[id]) : [...members]
  let left = total - (shrinks ? EMPTY_LANE * quiet.length : 0)
  const main = to !== 'both' && open.includes(to) && open.length > 1 ? to : null
  if (main !== null) {
    out[main] = Math.max(least, Math.min(left - (open.length - 1) * least, Math.round(left * (open.length === 2 ? 2 / 3 : 1 / 2))))
    left -= out[main]
  }
  const rest = open.filter(id => id !== main)
  rest.forEach((id, i) => {
    out[id] = Math.floor(left / rest.length) + (i < left % rest.length ? 1 : 0)
  })
  return out
}

/** The model a lane runs, as its top border names it: `GPT-6.2-Sol`, `Gemini 4 Neon`. */
export function modelLabel(guest: GuestId, s: Pick<TalkState, 'settings' | 'models'>): string {
  if (guest === 'gpt') {
    const id = s.settings.gpt.model ?? s.models.gpt
    return id === null ? 'GPT' : id.split('-').map(p => (p.toLowerCase() === 'gpt' ? 'GPT' : titleCase(p))).join('-')
  }
  if (guest === 'commandcode') {
    const id = s.settings.commandcode.model ?? s.models.commandcode
    return id === null ? SEAT_NAME.commandcode : cmdcLabel(id)
  }
  if (isOther(guest)) {
    // `opencode/deepseek-v4.1-flash-free`: the lane's border has room for the model, not for who serves it.
    const id = s.settings[guest].model ?? s.models[guest]
    return id === null || id === '' ? SEAT_NAME[guest] : (id.split('/').at(-1) ?? id)
  }
  const chosen = geminiChoice(s.settings.gemini).family
  const own = s.models.gemini
  const family = chosen ?? (own !== null && /^gemini-/.test(own) ? geminiChoice({ model: own, effort: null }).family : null)
  if (family !== null) return family.split('-').map(titleCase).join(' ')
  return own === null ? 'Gemini' : own.replace(/\s*\([^)]*\)\s*$/, '')
}

/** The model after the seat's own name in a lane's title: `6.2-Sol`, `4 Neon`; empty when only the seat is known. */
export function modelPart(guest: GuestId, s: Pick<TalkState, 'settings' | 'models'>): string {
  const label = modelLabel(guest, s)
  if (label === SEAT_NAME[guest]) return ''
  return guest === 'gpt' ? label.replace(/^GPT-?/, '') : guest === 'gemini' ? label.replace(/^Gemini\s*/, '') : label
}

/**
 * The effort a lane runs at, as its chip says: the one chosen, else the CLI's own. agy runs a
 * family it is told to use at that family's own default level, so that is unknown here (null).
 */
export function effortOf(guest: GuestId, s: Pick<TalkState, 'settings' | 'efforts' | 'models'>): string | null {
  if (guest !== 'gemini') return s.settings[guest].effort ?? s.efforts[guest]
  const c = geminiChoice(s.settings.gemini)
  if (c.effort !== null) return c.effort
  const own = modelLabel('gemini', { ...s, settings: { ...s.settings, gemini: { model: null, effort: null } } })
  return c.family !== null && modelLabel('gemini', s) !== own ? null : s.efforts.gemini
}

/** The value a picker marks `●`: the model or level the lane runs now. */
export function currentPick(guest: GuestId, kind: PickKind, s: Pick<TalkState, 'settings' | 'models' | 'efforts'>, items: readonly PickItem[]): string | null {
  if (kind === 'effort') return effortOf(guest, s)
  if (kind !== 'model') return null
  if (guest !== 'gemini') {
    const id = s.settings[guest].model ?? s.models[guest]
    if (id !== null && items.some(i => i.value === id)) return id
    return s.settings[guest].model === null ? 'default' : null
  }
  const chosen = geminiChoice(s.settings.gemini).family
  if (chosen !== null) return chosen
  const label = modelLabel('gemini', s)
  return items.find(i => i.value !== 'default' && i.label === label)?.value ?? 'default'
}

type Command = { name: string; detail: (to: Target, jobs: number, isWatching: boolean) => string; needsWords: boolean }

/** The / menu: each CLI's essentials, then Council's own. The quiet aliases (/pass, /both, /share, /claude, /models) are left out. */
export const COMMANDS: Command[] = [
  { name: 'model', detail: to => (to === 'both' ? 'pick each model' : `pick ${SEAT_NAME[to]}'s model`), needsWords: false },
  { name: 'effort', detail: to => `how hard ${to === 'both' ? 'each' : SEAT_NAME[to]} thinks`, needsWords: false },
  { name: 'resume', detail: to => `continue a past chat${to === 'both' ? ' (each)' : ''}`, needsWords: false },
  { name: 'new', detail: to => `start a fresh chat${to === 'both' ? ' (each)' : ''}`, needsWords: false },
  { name: 'usage', detail: to => (to === 'both' ? 'plan limits (each)' : `${SEAT_NAME[to]}'s plan limits`), needsWords: false },
  { name: 'stop', detail: to => (to === 'both' ? 'stop the replies' : 'stop the reply'), needsWords: false },
  { name: 'debate', detail: () => 'two models answer each other', needsWords: true },
  { name: 'review', detail: () => 'review uncommitted changes', needsWords: false },
  { name: 'helper', detail: () => 'start a background job', needsWords: true },
  { name: 'save', detail: () => 'write the chat to a file', needsWords: false },
  { name: 'work', detail: (_to, jobs) => (jobs > 0 ? `see jobs · ${jobs} running` : 'see jobs'), needsWords: false },
  { name: 'watch', detail: (_to, _jobs, isWatching) => `second opinion on commits · ${isWatching ? 'on' : 'off'}`, needsWords: false },
  { name: 'shot', detail: () => 'attach the clipboard picture', needsWords: false },
  { name: 'auto', detail: to => `Claude answers ${to === 'both' ? 'each' : SEAT_NAME[to]} by itself`, needsWords: false },
  { name: 'help', detail: () => 'every command', needsWords: false },
]

/** The menu rows for what has been typed: only while it is a `/word` with nothing after it; at most 6. */
export function menuItems(typed: string, _to: Target): Command[] {
  if (!typed.startsWith('/') || /\s/.test(typed)) return []
  const word = typed.slice(1).toLowerCase()
  return COMMANDS.filter(c => c.name.startsWith(word)).slice(0, 6)
}

type View = { width: number; isNewest: boolean; foldRows: number; gap: number; canRetry: boolean }

/** What a reply did, in a few words: its first two steps and how many more. */
function didText(actions: readonly string[]): string {
  const did = actions.filter(l => !l.startsWith('↻')).map(stripMark).filter(l => l !== '')
  if (did.length <= 2) return did.join(', ')
  return `${did.slice(0, 2).join(', ')} +${did.length - 2} more`
}

/** About how many rows a line of a lane's log takes, its gap above included. */
export function entryRows(c: ChatEntry, width: number, isOpen: boolean, v: { foldRows?: number; isNewest?: boolean; gap?: number; canRetry?: boolean } = {}): number {
  const gap = v.gap ?? 0
  if (c.from === 'note') return gap + c.text.split('\n').reduce((n, l) => n + rowsOf(l, width - 2), 0)
  if (c.from !== 'guest') return gap + Math.min(3, rowsOf(c.text, width - 4)) + (c.quote ? Math.min(2, rowsOf(c.quote, width - 4)) : 0) + (c.contextCount ? 1 : 0) + (c.hasShot ? 1 : 0)
  if (c.status === 'queued' || c.status === 'stopped') return gap + 1
  if (c.status === 'running') return gap + 1 + (c.live !== '' ? 1 : 0)
  if (c.status === 'failed') return gap + rowsOf(oneLine(c.text, 400), width - 2) + (v.canRetry === true ? 1 : 0)
  const body = isOpen ? { text: c.text, more: 0 } : fold(c.text, v.foldRows ?? 8, width - 2)
  return gap + rowsOf(body.text, width - 2) + (body.more > 0 || isOpen ? 1 : 0) + 1 + (v.isNewest === true ? 1 : 0)
}

function noteView(ui: UI, guest: GuestId, c: ChatEntry, v: View): RenderElement {
  const { Box, Text } = ui
  const line = (text: string, i: number): RenderElement => {
    // A usage note's title reads plain; its bars fill in the seat's colour, warning from 75%, error from 90%.
    const bar = c.kind === 'usage' && i > 0 ? /^(.*?)(█+)(░*)(.*)$/.exec(text) : null
    if (bar === null) {
      return (
        <Text key={`${c.id}-${i}`} dimColor={c.kind !== 'usage' || i > 0} wrap={c.kind === 'usage' ? 'truncate-end' : 'wrap'}>
          {text}
        </Text>
      )
    }
    const pct = Number(/(\d+)%/.exec(bar[4] ?? '')?.[1] ?? 0)
    const fill = pct >= 90 ? 'error' : pct >= 75 ? 'warning' : SEAT_COLOR[guest]
    return (
      <Text key={`${c.id}-${i}`} dimColor wrap="truncate-end">
        {bar[1]}
        <Text color={fill} dimColor={false}>
          {bar[2]}
        </Text>
        {`${bar[3] ?? ''}${bar[4] ?? ''}`}
      </Text>
    )
  }
  return (
    <Box key={c.id} flexDirection="row" marginTop={v.gap}>
      <Box width={2} flexShrink={0}>
        <Text dimColor>⎿</Text>
      </Box>
      <Box flexDirection="column" flexShrink={1}>
        {c.text.split('\n').map(line)}
      </Box>
    </Box>
  )
}

function askView(ui: UI, c: ChatEntry, v: View): RenderElement {
  const { Box, Text } = ui
  // Claude asking (the ask tool), or the person asking about Claude's answer: both wear Claude's mark.
  const isClaude = c.from === 'claude' || c.kind === 'check'
  return (
    <Box key={c.id} flexDirection="column" backgroundColor={BAND} paddingX={1} marginTop={v.gap}>
      <Box flexDirection="row">
        <Box width={2} flexShrink={0}>
          <Text color={isClaude ? SEAT_COLOR.claude : undefined} dimColor={!isClaude}>
            {isClaude ? '✻' : '›'}
          </Text>
        </Box>
        <Text wrap="wrap" maxLines={3}>
          {c.text}
        </Text>
      </Box>
      {c.quote !== undefined && (
        <Box paddingLeft={2}>
          <Text dimColor italic wrap="wrap" maxLines={2}>
            {`“${c.quote}”`}
          </Text>
        </Box>
      )}
      {(c.contextCount ?? 0) > 0 && (
        <Box paddingLeft={2}>
          <Text dimColor wrap="truncate-end">{`⎿ + context: ${c.contextCount === 1 ? 'the last message' : `the last ${c.contextCount} messages`}`}</Text>
        </Box>
      )}
      {c.hasShot === true && (
        <Box paddingLeft={2}>
          <Text dimColor>⎿ + screenshot</Text>
        </Box>
      )}
    </Box>
  )
}

function replyView(ui: UI, guest: GuestId, c: ChatEntry, s: TalkState, act: TalkActs, v: View): RenderElement {
  const { Box, Text, Markdown, Button } = ui
  const color = SEAT_COLOR[guest]
  const glyph = (mark: string, markColor: string | undefined, isDim = false): RenderElement => (
    <Box width={2} flexShrink={0}>
      <Text color={markColor} dimColor={isDim}>
        {mark}
      </Text>
    </Box>
  )
  if (c.status === 'queued') {
    return (
      <Box key={c.id} flexDirection="row" marginTop={v.gap}>
        {glyph(DOT, undefined, true)}
        <Text dimColor>waits for the reply before it</Text>
      </Box>
    )
  }
  if (c.status === 'running') {
    const word = c.live !== '' ? 'Writing' : c.actions.length > 0 ? 'Working' : 'Thinking'
    const step = stripMark(c.actions.filter(l => !l.startsWith('↻')).at(-1) ?? '')
    return (
      <Box key={c.id} flexDirection="column" marginTop={v.gap}>
        <Box flexDirection="row">
          {glyph(spin(s.now), color)}
          <Text color={color} wrap="truncate-end">
            {`${word}…`}
            {step !== '' && <Text dimColor>{` · ${step}`}</Text>}
          </Text>
        </Box>
        {c.live !== '' && (
          <Text dimColor italic wrap="truncate-start">
            {`  ${oneLine(c.live.slice(-300), 300)}`}
          </Text>
        )}
      </Box>
    )
  }
  if (c.status === 'failed') {
    return (
      <Box key={c.id} flexDirection="column" marginTop={v.gap}>
        <Box flexDirection="row">
          {glyph('✗', 'error')}
          <Text color="error" wrap="wrap">
            {oneLine(c.text, 400)}
          </Text>
        </Box>
        {v.canRetry && (
          <Box paddingLeft={2}>
            <Button key={`retry-${c.id}`} label="retry" plain onPress={() => act.retry(guest, c.id)}>
              <Text color={color}>↻ retry</Text>
            </Button>
          </Box>
        )}
      </Box>
    )
  }
  if (c.status === 'stopped') {
    return (
      <Box key={c.id} flexDirection="row" marginTop={v.gap}>
        {glyph('■', undefined, true)}
        <Text dimColor wrap="truncate-end">
          {`stopped${c.text !== '' && c.text !== 'stopped' ? ` · ${oneLine(c.text, 200)}` : ''}`}
        </Text>
      </Box>
    )
  }
  const isOpen = s.folds[c.id] ?? false
  const body = isOpen ? { text: c.text, more: 0 } : fold(c.text, v.foldRows, v.width - 2)
  const steps = c.actions.length
  const did = didText(c.actions)
  // The newest reply's button says it was sent; older replies keep the mark here.
  const meta = [mmss(c.ms), ...(c.tokens > 0 ? [`${kTokens(c.tokens)} tokens`] : []), ...(c.isShared === true && !v.isNewest ? ['→ Claude ✓'] : []), ...(did !== '' ? [did] : steps > 0 ? [`${steps} ${steps === 1 ? 'step' : 'steps'}`] : [])].join(' · ')
  const to = othersOf(guest, s.members)
  const isCrowded = to.length > 1 && v.width < 50
  return (
    <Box key={c.id} flexDirection="column" marginTop={v.gap}>
      <Box flexDirection="row">
        {glyph(DOT, color)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Markdown text={body.text} />
        </Box>
      </Box>
      {(body.more > 0 || isOpen) && (
        <Box paddingLeft={2}>
          <Button key={`fold-${c.id}`} label={isOpen ? 'show less' : 'show all'} plain onPress={() => act.fold(c.id)}>
            <Text color={color}>{isOpen ? '▴ show less' : `▾ ${body.more} more ${body.more === 1 ? 'line' : 'lines'}`}</Text>
          </Button>
        </Box>
      )}
      <Text dimColor wrap="truncate-end">
        {`  ⎿ ${meta}`}
      </Text>
      {v.isNewest && (
        <Box flexDirection="row" paddingLeft={2} columnGap={isCrowded ? (c.isShared === true ? 1 : 2) : 3}>
          <Button key={`claude-${c.id}`} label="to Claude" plain onPress={() => act.toClaude(guest, c.id)}>
            <Text color={SEAT_COLOR.claude} dimColor={c.isShared === true}>
              {c.isShared === true ? (isCrowded ? '✓ sent' : '✓ sent to Claude') : '→ Claude'}
            </Text>
          </Button>
          {to.map((id, i) => (
            <Button key={i === 0 ? `pass-${c.id}` : `pass-${c.id}-${id}`} label={`to ${SEAT_NAME[id]}`} plain onPress={() => act.pass(guest, c.id, id)}>
              <Text color={SEAT_COLOR[id]}>{`→ ${SHORT_NAME[id]}`}</Text>
            </Button>
          ))}
          <Button key={`copy-${c.id}`} label="copy" plain onPress={() => act.copy(guest, c.id)}>
            <Text dimColor>copy</Text>
          </Button>
        </Box>
      )}
    </Box>
  )
}

/** A lane's log: newest line at the bottom, scrolled back `scroll[guest]` rows by the wheel. */
function logView(ui: UI, guest: GuestId, s: TalkState, act: TalkActs, a: { rows: number; width: number; foldRows: number }): { tree: RenderElement; maxScroll: number } {
  const { Box, Text } = ui
  const list = s.chats[guest]
  const newest = [...list].reverse().find(c => c.from === 'guest' && c.status === 'done' && c.text !== '')
  // A failed reply can be sent again when it is the lane's last reply and answers a plain message of the person's.
  const lastReply = [...list].reverse().find(c => c.from === 'guest')
  const retryable = (c: ChatEntry, i: number): boolean => {
    const asked = list[i - 1]
    return c.status === 'failed' && c.id === lastReply?.id && asked?.from === 'person' && asked.kind === undefined && (asked.contextCount ?? 0) === 0 && asked.hasShot !== true
  }
  let total = 0
  const items = list.map((c, i) => {
    const before = list[i - 1]
    // A reply sits right under the message it answers; everything else gets a blank row above.
    const gap = i === 0 || (c.from === 'guest' && (before?.from === 'person' || before?.from === 'claude')) ? 0 : 1
    const v: View = { width: a.width, isNewest: c.id === newest?.id, foldRows: a.foldRows, gap, canRetry: retryable(c, i) }
    total += entryRows(c, a.width, s.folds[c.id] ?? false, v)
    return c.from === 'note' ? noteView(ui, guest, c, v) : c.from === 'guest' ? replyView(ui, guest, c, s, act, v) : askView(ui, c, v)
  })
  const maxScroll = Math.max(0, total - a.rows)
  const scroll = Math.min(s.scroll[guest], maxScroll)
  const name = SEAT_NAME[guest]
  const tree = (
    <Box key={`log-${guest}`} height={a.rows} overflow="hidden" flexDirection="column" justifyContent={list.length === 0 ? 'flex-start' : 'flex-end'} flexShrink={0}>
      {list.length === 0 ? (
        [
          <Text key="tip" dimColor wrap="truncate-end">
            {`Ask ${name} below.`}
          </Text>,
          <Text key="tip-2" dimColor wrap="truncate-end">
            /resume picks up a past chat.
          </Text>,
        ]
      ) : (
        <Box flexDirection="column" flexShrink={0} position="relative" top={scroll}>
          {items}
        </Box>
      )}
    </Box>
  )
  return { tree, maxScroll }
}

/** A rounded box in a lane's colour: its title and status in the top border, its controls in the bottom one. */
function frame(
  ui: UI,
  a: { key: string; color: string; isLit: boolean; height: number; width: number | undefined; head: RenderChildren; status: RenderChildren; foot: RenderChildren; footRight: RenderChildren; children: RenderChildren },
): RenderElement {
  const { Box } = ui
  return (
    <Box key={a.key} position="relative" flexDirection="column" height={a.height} width={a.width} flexShrink={0}>
      <Box borderStyle="round" borderColor={a.color} borderDimColor={!a.isLit} flexDirection="column" paddingX={1} height={a.height} overflow="hidden">
        {a.children}
      </Box>
      <Box position="absolute" top={0} left={2} flexDirection="row">
        {a.head}
      </Box>
      <Box position="absolute" top={0} right={2} flexDirection="row">
        {a.status}
      </Box>
      <Box position="absolute" bottom={0} left={2} flexDirection="row">
        {a.foot}
      </Box>
      <Box position="absolute" bottom={0} right={2} flexDirection="row">
        {a.footRight}
      </Box>
    </Box>
  )
}

function laneStatus(ui: UI, guest: GuestId, s: TalkState, width: number): { el: RenderElement | null; text: string } {
  const { Text } = ui
  const said = (text: string, props: { color?: string; dimColor?: boolean }): { el: RenderElement; text: string } => ({ el: <Text {...props}>{text}</Text>, text })
  if (s.missing[guest] !== null) return said(' not set up ', { color: 'error' })
  const list = s.chats[guest]
  const run = list.find(c => c.from === 'guest' && c.status === 'running')
  const waiting = list.filter(c => c.from === 'guest' && c.status === 'queued').length
  // Idle says nothing; the border's clock is the lane's only timer.
  if (run === undefined && s.autos[guest].phase === 'claude' && s.autos[guest].isOn) return said(width >= 44 ? ' ✻ Claude is reading ' : ' ✻ Claude ', { color: SEAT_COLOR.claude })
  if (run === undefined) return waiting > 0 ? said(` +${waiting} waiting `, { dimColor: true }) : { el: null, text: '' }
  const more = waiting === 0 ? '' : width >= 44 ? ` · ${waiting} waiting` : ` +${waiting}`
  return said(` ${spin(s.now)} ${mmss(s.now - run.at)}${more} `, { color: SEAT_COLOR[guest] })
}

const PICK_TITLE: Record<PickKind, string> = { model: 'pick a model', effort: 'pick an effort', resume: 'pick a chat' }

/** Rows a picker takes at the bottom of a lane whose log has `rows`: a row per item and `cancel`, as many as fit. */
function pickerRows(p: Picker, rows: number): number {
  const want = 1 + (p.isLoading || p.error !== null || p.items.length === 0 ? 2 : p.items.length + 1)
  return Math.max(1, Math.min(rows, want))
}

/** A picker in a lane, under its log: one Button per item, the current one marked, `cancel` last. */
function pickerView(ui: UI, guest: GuestId, p: Picker, s: TalkState, act: TalkActs, a: { rows: number; width: number }): RenderElement {
  const { Box, Text, Button } = ui
  const color = SEAT_COLOR[guest]
  const cancel = (
    <Button key={`cancel-${guest}`} label="cancel" plain onPress={() => act.cancelPick(guest)}>
      <Text dimColor>cancel</Text>
    </Button>
  )
  // A titled rule sets the picker apart from the chat above it.
  const title = PICK_TITLE[p.kind]
  const rule = (
    <Text key={`rule-${guest}`} dimColor wrap="truncate-end">
      {`── ${title} ${'─'.repeat(Math.max(2, a.width - title.length - 4))}`}
    </Text>
  )
  if (p.isLoading || p.error !== null || p.items.length === 0) {
    return (
      <Box key={`picker-${guest}`} flexDirection="column" height={a.rows} flexShrink={0}>
        {rule}
        {p.isLoading || p.error === null ? (
          <Text dimColor wrap="truncate-end">{p.isLoading ? `  ⎿ asking ${CLI_NAME[guest]}…` : `  ⎿ ${p.kind === 'resume' ? 'no saved chats yet' : 'nothing listed'}`}</Text>
        ) : (
          <Text color="error" wrap="truncate-end">{`  ✗ ${CLI_NAME[guest]} didn't answer: ${oneLine(p.error ?? '', 120)}`}</Text>
        )}
        <Box flexDirection="row" columnGap={2} paddingLeft={2}>
          {p.error !== null && (
            <Button key={`retry-${guest}`} label="retry" plain onPress={() => act.open(guest, p.kind)}>
              <Text color={color}>retry</Text>
            </Button>
          )}
          {cancel}
        </Box>
      </Box>
    )
  }
  const current = currentPick(guest, p.kind, s, p.items)
  // A page of rows over a last row with `more` and `cancel`; the first page shown holds the current item.
  const per = Math.max(1, a.rows - 2)
  const at = Math.max(0, p.items.findIndex(it => it.isCurrent || it.value === current))
  const start = p.items.length <= per ? 0 : Math.min(p.start ?? Math.floor(at / per) * per, p.items.length - 1)
  const shown = p.items.slice(start, start + per)
  const hidden = p.items.length - shown.length
  const next = start + per >= p.items.length ? 0 : start + per
  // Labels line up in a column; the `default · your setting` row stands apart from it.
  const labelWidth = Math.min(18, Math.max(0, ...shown.filter(i => i.value !== 'default' && i.detail !== '').map(i => i.label.length)))
  return (
    <Box key={`picker-${guest}`} flexDirection="column" height={a.rows} flexShrink={0}>
      {rule}
      {shown.map(it => {
        const isOn = it.isCurrent || it.value === current
        const head = clip(` ${isOn ? DOT : ' '} ${it.value === 'default' ? `${it.label} · ${it.detail}` : it.label.padEnd(it.detail === '' ? 0 : labelWidth)}`, a.width)
        const detail = it.value === 'default' || it.detail === '' ? '' : clip(`  ${it.detail}`, a.width - head.length)
        return (
          <Box key={`pick-row-${guest}-${it.value}`} flexShrink={0} width={a.width}>
            <Button key={`pick-${guest}-${it.value}`} label={it.label} plain onPress={() => act.pick(guest, it.value)}>
              <Text color={isOn ? color : undefined} bold={isOn}>
                {head}
              </Text>
              {detail !== '' && <Text dimColor>{detail}</Text>}
            </Button>
          </Box>
        )
      })}
      <Box flexDirection="row" columnGap={3} paddingLeft={2} flexShrink={0}>
        {hidden > 0 && (
          <Button key={`more-${guest}`} label="more" plain onPress={() => act.pickPage(guest, next)}>
            <Text color={color}>{`⋮ ${hidden} more`}</Text>
          </Button>
        )}
        {cancel}
      </Box>
    </Box>
  )
}

/** Rows the folder question needs; the lane's log gives them up. */
const FOLDER_ASK_ROWS = 11

/** Before CommandCode may work by itself in a folder: what that means, where, and the two answers. */
function folderAskView(ui: UI, a: FolderAsk, act: TalkActs, size: { rows: number; width: number }): RenderElement {
  const { Box, Text, Button } = ui
  const title = 'let it work by itself?'
  return (
    <Box key={`ask-${a.guest}`} flexDirection="column" height={size.rows} flexShrink={0}>
      <Text dimColor wrap="truncate-end">
        {`── ${title} ${'─'.repeat(Math.max(2, size.width - title.length - 4))}`}
      </Text>
      <Text bold wrap="wrap">
        {a.folder}
      </Text>
      <Text wrap="wrap">Rounds start here but are not confined here. Its permission prompts are off, so it can run any command and change any file on this PC. Commit or back up first.</Text>
      <Box flexDirection="row" columnGap={3}>
        <Button key="allow-folder" label="allow full access" plain onPress={() => act.allowFolder(true)}>
          <Text bold color={SEAT_COLOR[a.guest]}>
            Allow full access
          </Text>
        </Button>
        <Button key="cancel-folder" label="cancel" plain onPress={() => act.allowFolder(false)}>
          <Text dimColor>Cancel</Text>
        </Button>
      </Box>
    </Box>
  )
}

function lane(ui: UI, guest: GuestId, s: TalkState, act: TalkActs, a: { height: number; width: number; isSide: boolean }): { tree: RenderElement; rows: number; maxScroll: number } {
  const { Box, Text, Button } = ui
  const color = SEAT_COLOR[guest]
  const reason = s.missing[guest]
  const isBusy = s.chats[guest].some(c => c.from === 'guest' && c.status === 'running')
  const rows = Math.max(1, a.height - 2)
  const inner = Math.max(10, a.width - 4)
  const ask = reason === null && s.folderAsk?.guest === guest ? s.folderAsk : null
  const picker = reason === null && ask === null ? s.pickers[guest] : null
  const pickRows = ask !== null ? Math.min(rows, FOLDER_ASK_ROWS) : picker === null ? 0 : pickerRows(picker, rows)
  const logRows = rows - pickRows
  const log = reason === null && logRows > 0 ? logView(ui, guest, s, act, { rows: logRows, width: inner, foldRows: Math.max(3, Math.min(8, logRows - 3)) }) : null
  const chip = (key: string, label: string, onPress: () => void): RenderElement => (
    <Button key={key} label={label} plain onPress={onPress}>
      <Text dimColor>{` ${label} `}</Text>
    </Button>
  )
  const dot = (key: string): RenderElement => (
    <Text key={key} dimColor>
      ·
    </Text>
  )
  // The effort reads as a value (`high effort`); narrow lanes keep the level alone.
  const level = effortOf(guest, s)
  const effortLabel = a.width >= 44 ? `${level ?? 'default'} effort` : (level ?? 'effort')
  const auto = s.autos[guest]
  const autoLabel = !auto.isOn ? 'auto' : auto.round === 0 ? 'auto on' : `auto ${auto.round}/${auto.limit}`
  const foot =
    reason !== null
      ? null
      : auto.isOn
        ? [
            chip(`effort-${guest}`, effortLabel, () => act.open(guest, 'effort')),
            dot('d1'),
            <Button key={`auto-${guest}`} label={`${SEAT_NAME[guest]} auto`} plain onPress={() => act.auto(guest)}>
              <Text bold color={color}>{` ${autoLabel} `}</Text>
            </Button>,
            dot('d2'),
            chip(`stop-${guest}`, 'stop', () => act.stop(guest)),
          ]
      : [
          chip(`effort-${guest}`, effortLabel, () => act.open(guest, 'effort')),
          dot('d1'),
          ...(showsAuto(guest, s) ? [chip(`auto-${guest}`, 'auto', () => act.auto(guest)), dot('d3')] : []),
          chip(`new-${guest}`, 'new', () => act.open(guest, 'new')),
          dot('d2'),
          chip(`resume-${guest}`, 'resume', () => act.open(guest, 'resume')),
        ]
  const isScrolled = (log?.maxScroll ?? 0) > 0 && s.scroll[guest] > 0
  const usage = s.usage[guest]
  const meter = reason === null && usage !== null ? meterOf(usage) : null
  // Hidden until the first check; the window nearest its limit, in warning colour from 75%.
  const fit = footFit({ width: a.width, foot: reason !== null ? [] : auto.isOn ? [effortLabel, autoLabel, 'stop'] : [effortLabel, ...(showsAuto(guest, s) ? ['auto'] : []), 'new', 'resume'], isScrolled, meter: meter?.text ?? '' })
  const footRight = [
    fit.newest !== '' ? (
      <Button key={`newest-${guest}`} label="newest" plain onPress={() => act.newest(guest)}>
        <Text color={color}>{` ${fit.newest} `}</Text>
      </Button>
    ) : null,
    meter !== null && fit.meter !== '' ? (
      <Button key={`usage-${guest}`} label={`${SEAT_NAME[guest]} usage`} plain onPress={() => act.open(guest, 'usage')}>
        <Text color={meter.color}>{` ${fit.meter} `}</Text>
      </Button>
    ) : null,
  ]
  const status = laneStatus(ui, guest, s, a.width)
  // The seat in its colour, then the model dimmed, cut to leave the status its room.
  const seat = SEAT_NAME[guest]
  const model = clip(modelPart(guest, s), Math.max(0, a.width - 2 - 3 - seat.length - 1 - 1 - 1 - status.text.length - 2))
  const head = (
    <Button key={`model-${guest}`} label={`${seat} model`} plain onPress={() => act.open(guest, 'model')}>
      <Text color={color}>{` ${DOT} `}</Text>
      <Text bold color={color}>
        {seat}
      </Text>
      {model !== '' && <Text dimColor>{` ${model}`}</Text>}
      <Text>{' '}</Text>
    </Button>
  )
  const body: RenderChildren =
    reason !== null ? (
      <Text key={`missing-${guest}`} dimColor wrap="wrap">
        {`${GUEST_NAME[guest]} isn't set up here: ${reason}.`}
      </Text>
    ) : (
      <Box key={`body-${guest}`} flexDirection="column" height={rows} flexShrink={0}>
        {log?.tree}
        {ask !== null && folderAskView(ui, ask, act, { rows: pickRows, width: inner })}
        {picker !== null && pickerView(ui, guest, picker, s, act, { rows: pickRows, width: inner })}
      </Box>
    )
  const tree = frame(ui, {
    key: `lane-${guest}`,
    color,
    isLit: isBusy || s.to === 'both' || s.to === guest,
    height: a.height,
    width: a.isSide ? a.width : undefined,
    head,
    status: status.el,
    foot,
    footRight,
    children: body,
  })
  return { tree, rows, maxScroll: log?.maxScroll ?? 0 }
}

function sharedPrompt(ui: UI, s: TalkState, act: TalkActs, width: number): RenderElement {
  const { Box, Text, Button, Input } = ui
  const isNarrow = width < 40
  const chip = (to: Target, label: string): RenderElement => {
    const isOn = s.to === to
    const color = to === 'both' ? 'text' : SEAT_COLOR[to]
    return (
      <Box key={`to-box-${to}`} flexShrink={0}>
        <Button key={`to-${to}`} label={`to ${label}`} plain onPress={() => act.setTo(to)}>
          <Text bold={isOn} color={isOn ? color : undefined} dimColor={!isOn}>
            {`${isOn ? DOT : '○'} ${label}`}
          </Text>
        </Button>
      </Box>
    )
  }
  // Both names the models that will get it: one that can't run here is left out.
  const ready = s.members.filter(id => s.missing[id] === null)
  const placeholder = s.to !== 'both' ? `Ask ${SEAT_NAME[s.to]}…` : ready.length === 3 ? 'Ask all three…' : ready.length > 0 ? `Ask ${andList(ready.map(id => SEAT_NAME[id]))}…` : 'Ask…'
  const isCrowded = s.members.length > 2 && width < 56
  const shotLabel = ` ${s.hasShot ? '✓' : '+'} ${isNarrow ? 'shot' : 'screenshot'} `
  const typedWord = s.typed.slice(1).toLowerCase()
  const menu = menuItems(s.typed, s.to)
  const height = PROMPT_ROWS + menu.length
  return (
    <Box key="prompt" position="relative" flexDirection="column" height={height} flexShrink={0}>
      <Box borderStyle="round" borderColor="promptBorder" flexDirection="column" paddingX={1} height={height}>
        <Box flexDirection="row" columnGap={width >= 46 && !isCrowded ? 2 : 1}>
          {!isNarrow && !isCrowded && (
            <Box flexShrink={0}>
              <Text dimColor>To</Text>
            </Box>
          )}
          {s.members.map(id => chip(id, (isNarrow && isCrowded ? TINY_NAME : SHORT_NAME)[id]))}
          {s.members.length > 1 && chip('both', s.members.length === 2 ? 'Both' : 'All')}
          {!(isNarrow && isCrowded) && <Box flexGrow={1} />}
          <Box flexShrink={0}>
            <Button key="ctx" label="Claude's context" plain onPress={act.toggleContext}>
              <Text color={s.withContext ? SEAT_COLOR.claude : undefined} dimColor={!s.withContext}>
                {`${s.withContext ? '✓' : '+'} ${isNarrow || (isCrowded && width < 46) ? 'ctx' : width >= 52 && !isCrowded ? "Claude's context" : 'context'}`}
              </Text>
            </Button>
          </Box>
        </Box>
        <Input key="say-all" label="›" placeholder={placeholder} submitLabel="send" value={s.draft} autoFocus onInput={value => act.input(value)} onSubmit={value => act.submit(value)} />
        {/* Drawn after the field, so Down from it lands on the first row. */}
        {menu.map(c => (
          <Box key={`menu-row-${c.name}`} flexShrink={0} paddingLeft={2}>
            <Button key={`menu-${c.name}`} label={`/${c.name}`} plain onPress={() => act.menu(c.name)}>
              <Text bold>{`/${c.name.slice(0, typedWord.length)}`}</Text>
              <Text>{c.name.slice(typedWord.length).padEnd(9 - typedWord.length)}</Text>
              <Text dimColor>{clip(c.detail(s.to, s.busyJobs, s.isWatching), width - 16)}</Text>
            </Button>
          </Box>
        ))}
      </Box>
      <Box position="absolute" top={0} left={2}>
        <Button key="check" label="check Claude's answer" plain onPress={act.check}>
          <Text color={SEAT_COLOR.claude}>{isNarrow ? ' ✻ check Claude ' : " ✻ check Claude's answer "}</Text>
        </Button>
      </Box>
      <Box position="absolute" top={0} left={Math.max(0, width - shotLabel.length - 2)}>
        <Button key="shot" label="attach a screenshot" plain onPress={act.shot}>
          <Text color={s.hasShot ? 'success' : undefined} dimColor={!s.hasShot}>
            {shotLabel}
          </Text>
        </Button>
      </Box>
    </Box>
  )
}

/**
 * The Talk tab in `size.rows` rows from body row `size.top`: the lanes, then the prompt.
 * Also says where each lane's log landed and how far each can scroll back, for the wheel.
 */
export function drawTalk(
  ui: UI,
  s: TalkState,
  act: TalkActs,
  size: { width: number; rows: number; top: number; isSide: boolean },
): { tree: RenderElement; lanes: LaneBox[]; maxScroll: Record<GuestId, number> } {
  const { Box } = ui
  // The lanes give up rows while the / menu shows under the field.
  const menuRows = menuItems(s.typed, s.to).length
  const laneRows = Math.max(3 * Math.max(2, size.isSide ? 2 : s.members.length), size.rows - PROMPT_ROWS - menuRows)
  // A lane counts as busy once it holds a line or a picker; one that can't run counts as empty.
  const busy = perGuest(id => s.missing[id] === null && (s.chats[id].length > 0 || s.pickers[id] !== null || s.folderAsk?.guest === id))
  const heights = size.isSide ? perGuest(() => laneRows) : heightsOf(s.members, size.rows - PROMPT_ROWS, s.to, menuRows, busy)
  const part = Math.floor(size.width / Math.max(1, s.members.length))
  const widths = perGuest(id => (!size.isSide ? size.width : id === s.members.at(-1) ? size.width - part * (s.members.length - 1) : part))
  const lanes: LaneBox[] = []
  const maxScroll = perGuest(() => 0)
  let y = size.top
  let x = 0
  const trees = s.members.map(guest => {
    const height = heights[guest]
    const width = widths[guest]
    const drawn = lane(ui, guest, s, act, { height, width, isSide: size.isSide })
    lanes.push({ guest, top: y + 1, bottom: y + height - 1, left: x, right: x + width, rows: drawn.rows })
    maxScroll[guest] = drawn.maxScroll
    if (size.isSide) x += width
    else y += height
    return drawn.tree
  })
  const tree = (
    <Box flexDirection="column" height={size.rows} flexShrink={0}>
      <Box flexDirection={size.isSide ? 'row' : 'column'} height={laneRows} flexShrink={0}>
        {trees}
      </Box>
      {sharedPrompt(ui, s, act, size.width)}
    </Box>
  )
  return { tree, lanes, maxScroll }
}

/**
 * What a lane's bottom border holds on the right beside its chips (` x ` each, `·` between, from
 * column 2): ↓ newest while scrolled and the meter, giving up the meter first, then the word `newest`.
 */
export function footFit(a: { width: number; foot: string[]; isScrolled: boolean; meter: string }): { newest: string; meter: string } {
  const left = 2 + a.foot.reduce((n, l) => n + l.length + 2, 0) + Math.max(0, a.foot.length - 1)
  const fits = (parts: string[]): boolean => left + 1 + parts.filter(x => x !== '').reduce((n, x) => n + x.length + 2, 0) + 2 <= a.width
  const tries: [string, string][] = a.isScrolled ? [['↓ newest', a.meter], ['↓ newest', ''], ['↓', '']] : [['', a.meter], ['', '']]
  const [newest, meter] = tries.find(t => fits(t)) ?? tries[tries.length - 1] ?? ['', '']
  return { newest, meter }
}

/** The model's name in a lane's top border, shortened to leave room for the status on the right. */
export function headLabel(label: string, width: number, status: string): string {
  return clip(label, Math.max(4, width - 2 - 3 - 1 - 1 - status.length - 2))
}
