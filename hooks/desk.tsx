// The Council pane as the desktop app (and the other graphical surfaces) draw it: one thread
// that everyone in the line-up shares, each reply naming the model that wrote it and how fast; a message
// box lit in the colour of the model it goes to, glowing brighter as the effort goes up.
// The terminal keeps its own drawing (talk.tsx, and register.tsx's Work cards) untouched.

import type { Elements, RenderElement } from 'claude-code'

import type { ChatEntry, Chats, GuestId, PickKind, Picker, RunStatus } from '../types'
import { meterOf } from './lookups'
import { CLI_NAME, GUESTS, SEAT_COLOR, SEAT_NAME, SHORT_NAME, andList, kTokens, mmss, oneLine, perGuest } from './parse'
import { currentPick, effortOf, fold, menuItems, modelLabel, othersOf } from './talk'
import type { TalkActs, TalkState } from './talk'

export type DeskUI = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button' | 'Input' | 'Markdown' | 'Progress'>

/** What the desktop adds to the Talk tab's actions: a Stop on a reply that runs or waits. */
export type DeskActs = TalkActs & { tab(t: 'talk' | 'work'): void }

/** The faint fill behind the person's messages: grey at low alpha reads on light and dark alike. */
const BUBBLE = 'rgba(128,128,128,0.14)'
/** Replies past this many rows fold behind Show all. */
const FOLD_ROWS = 24
/** At this width, two replies to one message sit side by side. */
const PAIR_WIDTH = 96
const PICK_TITLE: Record<PickKind, string> = { model: 'pick a model', effort: 'pick an effort', resume: 'pick a chat' }
const MARK_COLOR: Record<string, string> = { '✓': 'success', '✗': 'error', '›': 'inactive', '↻': 'warning' }

// ---------------------------------------------------------------- effort, as the box shows it

/** Effort levels by how hard they push, 0 to 5; an unknown or default level counts as medium. */
const TIER: Record<string, number> = { none: 0, minimal: 0, low: 1, medium: 2, high: 3, xhigh: 4, max: 5, ultra: 5 }
export const effortTier = (level: string | null): number => (level === null ? 2 : (TIER[level.toLowerCase()] ?? 2))
/** How far the box's glow spreads at each tier, in cells: none up to medium's faint one, then brighter. */
export const GLOW: readonly number[] = [0, 0, 0.35, 0.8, 1.6, 2.4]
/** Five pips, as many lit as the tier. */
export const pips = (tier: number): string => '▰'.repeat(Math.min(5, tier)) + '▱'.repeat(Math.max(0, 5 - tier))

// ---------------------------------------------------------------- small words

const secs = (ms: number): string => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`)
/** Output tokens a second over the whole reply, start to end: what the person waited per token. */
export function speedOf(c: Pick<ChatEntry, 'ms' | 'tokensOut'>): string | null {
  const out = c.tokensOut ?? 0
  if (out <= 0 || c.ms < 500) return null
  const rate = out / (c.ms / 1000)
  return `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} tok/s`
}
const stripMark = (line: string): string => (MARK_COLOR[line.slice(0, 1)] !== undefined ? line.slice(1).trim() : line)
function didText(actions: readonly string[]): string {
  const did = actions.filter(l => !l.startsWith('↻')).map(stripMark).filter(l => l !== '')
  if (did.length <= 2) return did.join(', ')
  return `${did.slice(0, 2).join(', ')} +${did.length - 2} more`
}

// ---------------------------------------------------------------- the thread

type Msg = { kind: 'msg'; key: string; c: ChatEntry; lanes: GuestId[] }
type Reply = { kind: 'reply'; key: string; guest: GuestId; c: ChatEntry; ask: string | null; canRetry: boolean; isNewest: boolean }
type Note = { kind: 'note'; key: string; guest: GuestId; c: ChatEntry }
export type ThreadItem = Msg | Reply | Note

/** Two lanes' copies of one message sent to several: same words and kind, written within 3 s. */
const isTwin = (x: ChatEntry, y: ChatEntry): boolean =>
  x.from === y.from && x.text === y.text && x.kind === y.kind && Math.abs(x.at - y.at) <= 3000 && (x.contextCount ?? 0) === (y.contextCount ?? 0)

/**
 * The chats of whoever is in as one thread. Each lane keeps its own order; across lanes the
 * earlier entry goes first. A message sent to several shows once, its replies after it; each
 * reply knows the message it answers (`ask`, that message's item key).
 */
export function threadOf(chats: Chats, members: readonly GuestId[] = GUESTS): ThreadItem[] {
  const lanes = GUESTS.filter(id => members.includes(id) && chats[id] !== undefined)
  // Per lane: which message each reply answers, whether a failed one can be sent again, and the newest done one.
  const meta = new Map<string, { askId: string | null; canRetry: boolean; isNewest: boolean }>()
  for (const guest of lanes) {
    const list = chats[guest]
    const lastReply = [...list].reverse().find(c => c.from === 'guest')
    const newest = [...list].reverse().find(c => c.from === 'guest' && c.status === 'done' && c.text !== '')
    let askId: string | null = null
    list.forEach((c, i) => {
      if (c.from === 'person' || c.from === 'claude') askId = c.id
      if (c.from !== 'guest') return
      const asked = list[i - 1]
      const canRetry = c.status === 'failed' && c.id === lastReply?.id && asked?.from === 'person' && asked.kind === undefined && (asked.contextCount ?? 0) === 0 && asked.hasShot !== true
      meta.set(c.id, { askId, canRetry, isNewest: c.id === newest?.id })
    })
  }
  const at = perGuest(() => 0)
  const taken = new Set<string>()
  /** Each message's item key, by the entry id of every lane copy of it. */
  const itemOf = new Map<string, string>()
  const items: ThreadItem[] = []
  for (;;) {
    for (const id of lanes) {
      for (;;) {
        const head = chats[id][at[id]]
        if (head === undefined || !taken.has(head.id)) break
        at[id] += 1
      }
    }
    let guest: GuestId | null = null
    let c: ChatEntry | undefined
    for (const id of lanes) {
      const head = chats[id][at[id]]
      if (head !== undefined && (c === undefined || head.at < c.at)) {
        guest = id
        c = head
      }
    }
    if (guest === null || c === undefined) break
    const head = c
    at[guest] += 1
    if (c.from === 'person' || c.from === 'claude') {
      const key = `m-${c.id}`
      itemOf.set(c.id, key)
      const to: GuestId[] = [guest]
      for (const id of lanes) {
        if (id === guest) continue
        const twin = chats[id].slice(at[id]).find(x => !taken.has(x.id) && (x.from === 'person' || x.from === 'claude') && isTwin(head, x))
        if (twin === undefined) continue
        taken.add(twin.id)
        itemOf.set(twin.id, key)
        to.push(id)
      }
      items.push({ kind: 'msg', key, c, lanes: lanes.filter(id => to.includes(id)) })
    } else if (c.from === 'note') {
      items.push({ kind: 'note', key: `n-${c.id}`, guest, c })
    } else {
      const m = meta.get(c.id) ?? { askId: null, canRetry: false, isNewest: false }
      // The message a reply answers was drawn before it: its own lane's copy comes first in the lane.
      items.push({ kind: 'reply', key: `r-${c.id}`, guest, c, ask: m.askId === null ? null : (itemOf.get(m.askId) ?? null), canRetry: m.canRetry, isNewest: m.isNewest })
    }
  }
  return items
}

// ---------------------------------------------------------------- pieces

function dotName(ui: DeskUI, guest: GuestId, extra: string): RenderElement {
  const { Box, Text } = ui
  return (
    <Box key={`who-${guest}`} flexDirection="row" alignItems="center" gap="xs" flexWrap="wrap" flexShrink={0}>
      <Text color={SEAT_COLOR[guest]}>●</Text>
      <Text weight="semibold" color={SEAT_COLOR[guest]}>
        {SEAT_NAME[guest]}
      </Text>
      {extra !== '' && (
        <Text size="footnote" dimColor>
          {extra}
        </Text>
      )}
    </Box>
  )
}

function msgView(ui: DeskUI, m: Msg, width: number): RenderElement {
  const { Box, Text } = ui
  const c = m.c
  const isClaude = c.from === 'claude'
  const to = andList(m.lanes.map(id => SEAT_NAME[id]))
  const extras = [
    ...((c.contextCount ?? 0) > 0 ? [`+ Claude's context: ${c.contextCount === 1 ? 'the last message' : `the last ${c.contextCount} messages`}`] : []),
    ...(c.hasShot === true ? ['+ screenshot'] : []),
  ]
  return (
    <Box key={m.key} flexDirection="column" alignItems="flex-end" gap="xs" paddingLeft={Math.round(width * 0.12)} flexShrink={0}>
      <Text size="caption" dimColor>
        {`${isClaude ? 'Claude' : 'You'} → ${to}`}
      </Text>
      <Box backgroundColor={BUBBLE} borderStyle="round" borderColor={isClaude ? SEAT_COLOR.claude : BUBBLE} paddingX="sm" paddingY="xs" flexDirection="column" gap="xs">
        {c.kind === 'check' ? (
          <Text color={SEAT_COLOR.claude} weight="medium">
            ✻ Check Claude's answer
          </Text>
        ) : (
          <Text maxLines={10}>{c.text}</Text>
        )}
        {c.quote !== undefined && (
          <Text size="footnote" dimColor italic maxLines={2}>
            {`“${c.quote}”`}
          </Text>
        )}
      </Box>
      {extras.length > 0 && (
        <Text size="caption" dimColor>
          {extras.join(' · ')}
        </Text>
      )}
    </Box>
  )
}

function noteView(ui: DeskUI, n: Note): RenderElement {
  const { Box, Text } = ui
  const lines = n.c.text.split('\n')
  if (n.c.kind === 'usage') {
    return (
      <Box key={n.key} flexDirection="column" gap="xs" borderStyle="round" borderColor="subtle" borderDimColor padding="sm" flexShrink={0}>
        {dotName(ui, n.guest, lines[0] ?? '')}
        {lines.slice(1).map((line, i) => {
          const bar = /^(.*?)(█+)(░*)(.*)$/.exec(line)
          if (bar === null) {
            return (
              <Text key={`${n.key}-${i}`} size="footnote" dimColor>
                {line}
              </Text>
            )
          }
          const pct = Number(/(\d+)%/.exec(bar[4] ?? '')?.[1] ?? 0)
          const fill = pct >= 90 ? 'error' : pct >= 75 ? 'warning' : SEAT_COLOR[n.guest]
          return (
            <Text key={`${n.key}-${i}`} size="footnote" mono dimColor>
              {bar[1]}
              <Text color={fill} dimColor={false}>
                {bar[2]}
              </Text>
              {`${bar[3] ?? ''}${bar[4] ?? ''}`}
            </Text>
          )
        })}
      </Box>
    )
  }
  return (
    <Box key={n.key} flexDirection="row" justifyContent="center" flexShrink={0}>
      <Text size="caption" dimColor wrap="wrap">
        {`${SEAT_NAME[n.guest]} · ${lines.join(' · ')}`}
      </Text>
    </Box>
  )
}

function replyView(ui: DeskUI, r: Reply, s: TalkState, act: DeskActs, width: number): RenderElement {
  const { Box, Text, Button, Markdown, Progress } = ui
  const { guest, c } = r
  const color = SEAT_COLOR[guest]
  const others = othersOf(guest, s.members)
  // The model that wrote it, as its lane named it then; a reply still to come names the model it will run.
  const live = c.status === 'running' || c.status === 'queued'
  const named = c.model ?? (live ? modelLabel(guest, s) : '')
  // A lane whose CLI names no model is labelled by the seat alone: no second `GPT`.
  const model = named === SEAT_NAME[guest] ? '' : named
  const level = c.model !== undefined ? (c.effort ?? null) : live ? effortOf(guest, s) : null
  const ident = [model, ...(level !== null && model !== '' ? [`${level} effort`] : []), ...(c.about !== undefined ? [c.about] : [])].join(' · ')
  const head = dotName(ui, guest, ident)

  if (c.status === 'queued') {
    return (
      <Box key={r.key} flexDirection="column" gap="xs" flexShrink={0}>
        {head}
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Text size="footnote" dimColor>
            Waits for the reply before it
          </Text>
          <Button key={`stop-${c.id}`} label="Cancel" dimColor onPress={() => act.stop(guest)} />
        </Box>
      </Box>
    )
  }
  if (c.status === 'running') {
    const word = c.live !== '' ? 'Writing' : c.actions.length > 0 ? 'Working' : 'Thinking'
    const step = stripMark(c.actions.filter(l => !l.startsWith('↻')).at(-1) ?? '')
    return (
      <Box key={r.key} flexDirection="column" gap="xs" flexShrink={0}>
        {head}
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Box flexGrow={1} flexShrink={1}>
            <Progress label={`${word}…${step !== '' ? ` ${oneLine(step, 80)}` : ''}`} valueText={mmss(s.now - c.at)} color={color} />
          </Box>
          <Button key={`stop-${c.id}`} label="Stop" dimColor onPress={() => act.stop(guest)} />
        </Box>
        {c.live !== '' && (
          <Text size="footnote" dimColor italic maxLines={3}>
            {oneLine(c.live.slice(-360), 360)}
          </Text>
        )}
      </Box>
    )
  }
  if (c.status === 'failed') {
    return (
      <Box key={r.key} flexDirection="column" gap="xs" flexShrink={0}>
        {head}
        <Text color="error" wrap="wrap">
          {`✗ ${oneLine(c.text, 400)}`}
        </Text>
        {r.canRetry && (
          <Box flexDirection="row">
            <Button key={`retry-${c.id}`} label="Retry" onPress={() => act.retry(guest, c.id)} />
          </Box>
        )}
      </Box>
    )
  }
  if (c.status === 'stopped') {
    return (
      <Box key={r.key} flexDirection="column" gap="xs" flexShrink={0}>
        {head}
        <Text size="footnote" dimColor>
          {`■ stopped${c.text !== '' && c.text !== 'stopped' ? ` · ${oneLine(c.text, 200)}` : ''}`}
        </Text>
      </Box>
    )
  }
  const isOpen = s.folds[c.id] ?? false
  const body = isOpen ? { text: c.text, more: 0 } : fold(c.text, FOLD_ROWS, Math.max(20, width - 4))
  const speed = speedOf(c)
  const tokens = (c.tokensOut ?? 0) > 0 ? `${kTokens(c.tokensOut ?? 0)} tokens` : c.tokens > 0 ? `${kTokens(c.tokens)} tokens` : ''
  const did = didText(c.actions)
  const meta = [secs(c.ms), ...(tokens !== '' ? [tokens] : []), ...(speed !== null ? [speed] : []), ...(did !== '' ? [did] : [])].join(' · ')
  // The newest reply in each lane keeps its actions in view; older ones show them under the pointer.
  // No key of its own: a keyed Box is its own hover scope, and this one is hidden until hovered.
  const actions = (
    <Box flexDirection="row" gap="xs" flexWrap="wrap" display={r.isNewest ? 'flex' : 'none'} hover={r.isNewest ? undefined : { display: 'flex' }}>
      <Button key={`claude-${c.id}`} label={c.isShared === true ? 'Sent to Claude' : 'To Claude'} dimColor={c.isShared === true} onPress={() => act.toClaude(guest, c.id)}>
        <Text color={c.isShared === true ? undefined : SEAT_COLOR.claude}>{c.isShared === true ? '✓ Sent to Claude' : '→ Claude'}</Text>
      </Button>
      {others.map((id, i) => (
        <Button key={i === 0 ? `pass-${c.id}` : `pass-${c.id}-${id}`} label={`To ${SEAT_NAME[id]}`} onPress={() => act.pass(guest, c.id, id)}>
          <Text color={SEAT_COLOR[id]}>{`→ ${SEAT_NAME[id]}`}</Text>
        </Button>
      ))}
      <Button key={`copy-${c.id}`} label="Copy" dimColor onPress={() => act.copy(guest, c.id)} />
    </Box>
  )
  return (
    <Box key={r.key} flexDirection="column" gap="xs" flexShrink={0}>
      {head}
      <Markdown text={body.text} />
      {(body.more > 0 || isOpen) && (
        <Box flexDirection="row">
          <Button key={`fold-${c.id}`} label={isOpen ? 'Show less' : `Show all · ${body.more} more ${body.more === 1 ? 'line' : 'lines'}`} dimColor onPress={() => act.fold(c.id)} />
        </Box>
      )}
      <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
        <Text size="caption" dimColor tabular>
          {meta}
        </Text>
        {actions}
      </Box>
    </Box>
  )
}

// ---------------------------------------------------------------- the top row, pickers, the box

function header(ui: DeskUI, s: TalkState, act: DeskActs, a: { tab: 'talk' | 'work'; unseen: number }): RenderElement {
  const { Box, Text, Button } = ui
  const tab = (id: 'talk' | 'work', label: string): RenderElement => (
    <Button key={`tab-${id}`} label={label} variant={a.tab === id ? 'primary' : 'secondary'} dimColor={a.tab !== id} onPress={() => act.tab(id)} />
  )
  const talk = a.unseen > 0 && a.tab !== 'talk' ? `Talk · ${a.unseen} new` : 'Talk'
  const work = s.busyJobs > 0 ? `Work · ${s.busyJobs} running` : 'Work'
  const chip = (guest: GuestId): RenderElement => {
    if (s.missing[guest] !== null) {
      return (
        <Text key={`chip-${guest}`} size="footnote" color="error">
          {`${SEAT_NAME[guest]} isn't set up`}
        </Text>
      )
    }
    const usage = s.usage[guest]
    const meter = usage === null ? null : meterOf(usage)
    return (
      <Button key={`model-${guest}`} label={`${SEAT_NAME[guest]} model`} dimColor onPress={() => act.open(guest, 'model')}>
        <Text color={SEAT_COLOR[guest]}>●</Text>
        {` ${modelLabel(guest, s)}`}
        {meter !== null && meter.text !== '' && <Text color={meter.color === 'inactive' ? undefined : meter.color} dimColor={meter.color === 'inactive'}>{` · ${meter.text}`}</Text>}
      </Button>
    )
  }
  return (
    <Box key="head" flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap" flexShrink={0}>
      <Box flexDirection="row" gap="xs" flexShrink={0}>
        {tab('talk', talk)}
        {tab('work', work)}
      </Box>
      <Box flexGrow={1} />
      {a.tab === 'talk' && s.members.map(chip)}
    </Box>
  )
}

function pickerView(ui: DeskUI, guest: GuestId, p: Picker, s: TalkState, act: DeskActs): RenderElement {
  const { Box, Text, Button, Progress } = ui
  const color = SEAT_COLOR[guest]
  const top = (
    <Box key="top" flexDirection="row" alignItems="center" gap="xs">
      <Text color={color}>●</Text>
      <Text weight="semibold">{`${SEAT_NAME[guest]} · ${PICK_TITLE[p.kind]}`}</Text>
      <Box flexGrow={1} />
      <Button key={`cancel-${guest}`} label="Cancel" dimColor onPress={() => act.cancelPick(guest)} />
    </Box>
  )
  let body: RenderElement
  if (p.isLoading) {
    body = <Progress key="loading" label={`Asking ${CLI_NAME[guest]}…`} color={color} />
  } else if (p.error !== null) {
    body = (
      <Box key="error" flexDirection="column" gap="xs">
        <Text color="error" wrap="wrap">{`${CLI_NAME[guest]} didn't answer: ${oneLine(p.error, 160)}`}</Text>
        <Box flexDirection="row">
          <Button key={`retry-${guest}`} label="Retry" onPress={() => act.open(guest, p.kind)} />
        </Box>
      </Box>
    )
  } else if (p.items.length === 0) {
    body = (
      <Text key="none" size="footnote" dimColor>
        {p.kind === 'resume' ? 'No saved chats yet.' : 'Nothing listed.'}
      </Text>
    )
  } else {
    const current = currentPick(guest, p.kind, s, p.items)
    const per = p.kind === 'effort' ? p.items.length : 8
    const at = Math.max(0, p.items.findIndex(it => it.isCurrent || it.value === current))
    const start = p.items.length <= per ? 0 : Math.min(p.start ?? Math.floor(at / per) * per, p.items.length - 1)
    const shown = p.items.slice(start, start + per)
    const next = start + per >= p.items.length ? 0 : start + per
    const isRow = p.kind === 'effort'
    body = (
      <Box key="items" flexDirection={isRow ? 'row' : 'column'} gap="xs" flexWrap={isRow ? 'wrap' : 'nowrap'} alignItems={isRow ? 'center' : 'flex-start'}>
        {shown.map(it => {
          const isOn = it.isCurrent || it.value === current
          const tier = p.kind === 'effort' ? effortTier(it.value === 'default' ? null : it.value) : -1
          return (
            <Button key={`pick-${guest}-${it.value}`} label={it.label} variant={isOn ? 'primary' : 'secondary'} onPress={() => act.pick(guest, it.value)}>
              {tier >= 0 && <Text color={color}>{`${pips(tier)} `}</Text>}
              {isOn ? `✓ ${it.label}` : it.label}
              {it.detail !== '' && <Text dimColor>{`  ${oneLine(it.detail, 60)}`}</Text>}
            </Button>
          )
        })}
        {p.items.length > shown.length && <Button key={`more-${guest}`} label={`More · ${p.items.length - shown.length}`} dimColor onPress={() => act.pickPage(guest, next)} />}
      </Box>
    )
  }
  return (
    <Box key={`picker-${guest}`} flexDirection="column" gap="xs" borderStyle="round" borderColor={color} padding="sm" flexShrink={0}>
      {top}
      {body}
    </Box>
  )
}

/**
 * The message box, outlined in the colour of the model it goes to (dim at low effort) and
 * glowing in it from medium up, brighter with each level. To Both, each model's glow leans to
 * its own side. `canGlow` is the desktop's alone: elsewhere a glow would draw as a second line.
 */
function composer(ui: DeskUI, s: TalkState, act: DeskActs, a: { width: number; canGlow: boolean }): RenderElement {
  const { Box, Text, Button, Input } = ui
  const ready = s.members.filter(id => s.missing[id] === null)
  const lanes: GuestId[] = s.to === 'both' ? ready : [s.to]
  const single = s.to === 'both' ? null : s.to
  const levels = lanes.map(id => ({ id, level: effortOf(id, s) })).map(x => ({ ...x, tier: effortTier(x.level) }))
  const glows: RenderElement[] = []
  if (a.canGlow) {
    for (const x of levels) {
      const spread = GLOW[x.tier] ?? 0
      if (spread <= 0) continue
      // Two glows lean to their own sides; a third sits between them.
      const lean = single !== null || lanes.length === 1 ? 0 : x.id === lanes[0] ? -1 : x.id === lanes[lanes.length - 1] ? 1 : 0
      glows.push(<Box key={`glow-${x.id}`} position="absolute" top={0} bottom={0} left={lean} right={-lean} borderStyle="round" borderColor={SEAT_COLOR[x.id]} blur={spread} />)
      // The top level gets a second, tight ring: a hotter edge inside the wide glow.
      if (single !== null && x.tier >= 5) glows.push(<Box key={`glow-${x.id}-core`} position="absolute" top={0} bottom={0} left={0} right={0} borderStyle="round" borderColor={SEAT_COLOR[x.id]} blur={0.5} />)
    }
  }
  const tierOne = levels[0]?.tier ?? 2
  const border = single !== null ? SEAT_COLOR[single] : 'promptBorder'
  const to = (id: GuestId | 'both', label: string): RenderElement => {
    const isOn = s.to === id
    return (
      <Button key={`to-${id}`} label={`To ${label}`} variant={isOn ? 'primary' : 'secondary'} dimColor={!isOn} onPress={() => act.setTo(id)}>
        {id !== 'both' && <Text color={SEAT_COLOR[id]}>{'● '}</Text>}
        {label}
      </Button>
    )
  }
  const efforts = levels.map(x => (
    <Button key={`effort-${x.id}`} label={`${SEAT_NAME[x.id]} effort`} dimColor onPress={() => act.open(x.id, 'effort')}>
      {single === null && `${SEAT_NAME[x.id]} `}
      <Text color={SEAT_COLOR[x.id]}>{pips(x.tier)}</Text>
      {` ${x.level ?? 'default'}`}
    </Button>
  ))
  const names = ready.length === 3 ? 'all three' : andList(ready.map(id => SEAT_NAME[id]))
  const placeholder = single !== null ? `Ask ${SEAT_NAME[single]}…  / for commands` : names !== '' ? `Ask ${names}…  / for commands` : 'None of the agents is set up here'
  // Auto, for the one agent the message goes to; one whose auto is on keeps its switch in view.
  const autos = s.members
    .filter(id => s.missing[id] === null && (s.autos[id].isOn || id === single))
    .map(id => {
      const auto = s.autos[id]
      return (
        <Button key={`auto-${id}`} label={`${SEAT_NAME[id]} auto`} dimColor={!auto.isOn} variant={auto.isOn ? 'primary' : 'secondary'} onPress={() => act.auto(id)}>
          {id !== single && <Text color={SEAT_COLOR[id]}>{`${SEAT_NAME[id]} `}</Text>}
          {auto.isOn ? (auto.round === 0 ? 'auto on' : `auto ${auto.round}/${auto.limit}`) : 'auto'}
        </Button>
      )
    })
  const typedWord = s.typed.slice(1).toLowerCase()
  const menu = menuItems(s.typed, s.to)
  return (
    <Box key="composer-wrap" position="relative" flexDirection="column" flexShrink={0}>
      {glows}
      <Box
        key="composer"
        position="relative"
        flexDirection="column"
        gap="xs"
        borderStyle="round"
        borderColor={border}
        borderDimColor={single !== null && tierOne <= 1}
        padding="sm"
      >
        <Box flexDirection="row" alignItems="center" gap="xs" flexWrap="wrap">
          {s.members.map(id => to(id, a.width < 60 ? SHORT_NAME[id] : SEAT_NAME[id]))}
          {s.members.length > 1 && to('both', s.members.length === 2 ? 'Both' : 'All')}
          <Box flexGrow={1} />
          {efforts}
          {autos}
        </Box>
        <Input key="say-all" placeholder={placeholder} rows={2} submitLabel="Send" value={s.draft} autoFocus onInput={value => act.input(value)} onSubmit={value => act.submit(value)} />
        {menu.length > 0 && (
          <Box key="menu" flexDirection="column" gap="xs">
            {menu.map(c => (
              <Button key={`menu-${c.name}`} label={`/${c.name}`} dimColor onPress={() => act.menu(c.name)}>
                <Text weight="semibold">{`/${c.name.slice(0, typedWord.length)}`}</Text>
                {c.name.slice(typedWord.length)}
                <Text dimColor>{`  ${oneLine(c.detail(s.to, s.busyJobs, s.isWatching), Math.max(20, a.width - 20))}`}</Text>
              </Button>
            ))}
          </Box>
        )}
        <Box flexDirection="row" alignItems="center" gap="xs" flexWrap="wrap">
          <Button key="check" label="Check Claude's answer" onPress={act.check}>
            <Text color={SEAT_COLOR.claude}>{a.width >= 56 ? "✻ Check Claude's answer" : '✻ Check Claude'}</Text>
          </Button>
          <Box flexGrow={1} />
          {s.isWatching && (
            <Text size="caption" dimColor>
              watching commits
            </Text>
          )}
          <Button key="ctx" label="Claude's context" dimColor={!s.withContext} onPress={act.toggleContext}>
            {s.withContext ? <Text color={SEAT_COLOR.claude}>✓ Claude's context</Text> : a.width >= 60 ? "+ Claude's context" : '+ Context'}
          </Button>
          <Button key="shot" label="Attach a screenshot" dimColor={!s.hasShot} onPress={act.shot}>
            {s.hasShot ? <Text color="success">✓ Screenshot</Text> : '+ Screenshot'}
          </Button>
        </Box>
      </Box>
    </Box>
  )
}

// ---------------------------------------------------------------- the Talk tab

/** Before CommandCode may work by itself in a folder: what that means, where, and the two answers. */
function folderAskView(ui: DeskUI, a: { guest: GuestId; folder: string }, act: DeskActs): RenderElement {
  const { Box, Text, Button } = ui
  return (
    <Box key="folder-ask" flexDirection="column" gap="xs" borderStyle="round" borderColor={SEAT_COLOR[a.guest]} padding="sm" flexShrink={0}>
      <Text weight="semibold">{`Let ${SEAT_NAME[a.guest]} work by itself?`}</Text>
      <Text mono wrap="wrap">
        {a.folder}
      </Text>
      <Text wrap="wrap">Rounds start here but are not confined here. Its permission prompts are off, so it can run any command and change any file on this PC. Commit or back up first.</Text>
      <Box flexDirection="row" gap="xs">
        <Button key="allow-folder" label="Allow full access" variant="primary" onPress={() => act.allowFolder(true)} />
        <Button key="cancel-folder" label="Cancel" dimColor onPress={() => act.allowFolder(false)} />
      </Box>
    </Box>
  )
}

/** The Talk tab: the thread, newest at the bottom right above any open picker and the box. */
export function drawDeskTalk(ui: DeskUI, s: TalkState, act: DeskActs, a: { width: number; canGlow: boolean }): RenderElement {
  const { Box, Text, Button } = ui
  const items = threadOf(s.chats, s.members)
  const isWide = a.width >= PAIR_WIDTH
  const rows: RenderElement[] = []
  for (let i = 0; i < items.length; i++) {
    const x = items[i]
    const y = items[i + 1]
    if (x === undefined) continue
    if (x.kind === 'msg') rows.push(msgView(ui, x, a.width))
    else if (x.kind === 'note') rows.push(noteView(ui, x))
    else if (isWide && y?.kind === 'reply' && y.guest !== x.guest && x.ask !== null && y.ask === x.ask) {
      // Two answers to one message, side by side.
      const half = Math.floor((a.width - 3) / 2)
      rows.push(
        <Box key={`pair-${x.key}`} flexDirection="row" gap="lg" flexShrink={0}>
          <Box flexDirection="column" flexGrow={1} width={0}>
            {replyView(ui, x, s, act, half)}
          </Box>
          <Box flexDirection="column" flexGrow={1} width={0}>
            {replyView(ui, y, s, act, half)}
          </Box>
        </Box>,
      )
      i++
    } else rows.push(replyView(ui, x, s, act, a.width))
  }
  const empty = (
    <Box key="empty" flexDirection="column" gap="xs" alignItems="center" flexShrink={0}>
      <Text dimColor>{s.members.length === 1 ? `Ask ${SEAT_NAME[s.members[0] ?? 'gpt']} below.` : `Ask ${s.members.map(id => SEAT_NAME[id]).join(', ')} or ${s.members.length === 2 ? 'both' : 'all three'} below.`}</Text>
      <Text size="footnote" dimColor>
        / lists commands: /model, /effort, /resume, /new, /usage, /debate, /helper, /auto
      </Text>
    </Box>
  )
  const ask = s.folderAsk
  const pickers = s.members.flatMap(id => {
    const p = s.missing[id] === null ? s.pickers[id] : null
    return p === null ? [] : [pickerView(ui, id, p, s, act)]
  })
  return (
    <Box key="talk" flexDirection="column" gap="md" flexGrow={1}>
      <Box key="thread" flexDirection="column" justifyContent="flex-end" gap="md" flexGrow={1}>
        {rows.length === 0 ? empty : rows}
      </Box>
      {s.members
        .filter(id => s.autos[id].isOn && s.autos[id].phase === 'claude')
        .map(id => (
          <Box key={`reading-${id}`} flexDirection="row" alignItems="center" gap="sm" flexShrink={0}>
            <Text size="footnote" color={SEAT_COLOR.claude}>{`✻ Claude is reading ${SEAT_NAME[id]}'s round ${s.autos[id].round} of at most ${s.autos[id].limit}`}</Text>
            <Button key={`stop-auto-${id}`} label="Stop" dimColor onPress={() => act.stop(id)} />
          </Box>
        ))}
      {ask !== null && folderAskView(ui, ask, act)}
      {pickers}
      {composer(ui, s, act, a)}
    </Box>
  )
}

// ---------------------------------------------------------------- the Work tab

/** One card's worth of a job, worked out from its runs: the view keeps no logic of its own. */
export type DeskJob = {
  key: string
  seat: GuestId | 'claude'
  isTable: boolean
  /** `Roundtable`, `GPT helper #3`, `Gemini subagent`. */
  label: string
  title: string
  status: RunStatus
  took: string
  step: string
  /** A roundtable's seats, each with how its last run went. */
  seats: { seat: GuestId | 'claude'; status: RunStatus; took: string }[]
  lines: string[]
  live: string
  report: string
  meta: string
  where: string
  canStop: boolean
  canReview: boolean
}

export type DeskWorkActs = { stop(key: string): void; review(key: string): void }

const STATUS_COLOR: Record<RunStatus, string | undefined> = { running: undefined, done: 'success', failed: 'error', stopped: undefined }
const STATUS_MARK: Record<RunStatus, string> = { running: '…', done: '✓', failed: '✗', stopped: '■' }

function jobCard(ui: DeskUI, j: DeskJob, act: DeskWorkActs): RenderElement {
  const { Box, Text, Button, Progress } = ui
  const color = j.isTable ? 'suggestion' : SEAT_COLOR[j.seat]
  const isRunning = j.status === 'running'
  const status = isRunning ? j.took : j.status === 'done' ? `✓ ${j.took}` : j.status === 'failed' ? `✗ failed · ${j.took}` : `■ stopped · ${j.took}`
  return (
    <Box key={`job-${j.key}`} flexDirection="column" gap="xs" borderStyle="round" borderColor={isRunning ? color : 'subtle'} borderDimColor={!isRunning} padding="sm" flexShrink={0}>
      <Box flexDirection="row" alignItems="center" gap="xs">
        <Text color={color}>●</Text>
        <Text size="footnote" weight="semibold" color={color}>
          {j.label}
        </Text>
        {j.where !== '' && (
          <Text size="caption" dimColor>
            {`· ${j.where}`}
          </Text>
        )}
        <Box flexGrow={1} />
        <Text size="caption" color={STATUS_COLOR[j.status]} dimColor={j.status === 'stopped' || isRunning} tabular>
          {status}
        </Text>
      </Box>
      <Text weight="semibold" wrap="wrap" maxLines={2}>
        {j.title}
      </Text>
      {isRunning && <Progress label={j.step !== '' ? oneLine(j.step, 90) : 'Working…'} color={color} />}
      {j.isTable && j.seats.length > 0 && (
        <Box flexDirection="row" gap="md" flexWrap="wrap">
          {j.seats.map(x => (
            <Box key={`seat-${x.seat}`} flexDirection="row" alignItems="center" gap="xs">
              <Text color={SEAT_COLOR[x.seat]}>●</Text>
              <Text size="footnote">{SEAT_NAME[x.seat]}</Text>
              <Text size="footnote" color={STATUS_COLOR[x.status]} dimColor={x.status === 'stopped'}>
                {STATUS_MARK[x.status]}
              </Text>
              <Text size="caption" dimColor tabular>
                {x.took}
              </Text>
            </Box>
          ))}
        </Box>
      )}
      {j.report !== '' ? (
        <Text size="footnote" wrap="wrap" maxLines={6}>
          {j.report}
        </Text>
      ) : (
        j.lines.slice(-3).map((l, i) => {
          const mark = MARK_COLOR[l.slice(0, 1)]
          return (
            <Text key={`l${i}`} size="footnote" dimColor wrap="end">
              {mark !== undefined && <Text color={mark} dimColor={false}>{`${l.slice(0, 1)} `}</Text>}
              {mark !== undefined ? l.slice(1).trim() : l}
            </Text>
          )
        })
      )}
      {isRunning && j.live !== '' && (
        <Text size="footnote" dimColor italic maxLines={2}>
          {oneLine(j.live, 240)}
        </Text>
      )}
      {j.meta !== '' && (
        <Text size="caption" dimColor wrap="wrap" maxLines={2}>
          {j.meta}
        </Text>
      )}
      {(j.canStop || j.canReview) && (
        <Box flexDirection="row" gap="xs">
          {j.canReview && <Button key={`review-${j.key}`} label="Ask Claude to review" variant="primary" onPress={() => act.review(j.key)} />}
          {j.canStop && <Button key={`stop-${j.key}`} label="Stop" dimColor onPress={() => act.stop(j.key)} />}
        </Box>
      )}
    </Box>
  )
}

export function drawDeskWork(ui: DeskUI, jobs: readonly DeskJob[], act: DeskWorkActs): RenderElement {
  const { Box, Text } = ui
  if (jobs.length === 0) {
    return (
      <Box key="work" flexDirection="column" gap="xs" padding="sm">
        <Text dimColor wrap="wrap">
          No jobs yet. Roundtables, helper jobs and GPT or Gemini subagents show up here, one card each.
        </Text>
        <Text size="footnote" dimColor wrap="wrap">
          {'/roundtable <question> · /helper gpt <task> · or ask Claude for one'}
        </Text>
      </Box>
    )
  }
  return (
    <Box key="work" flexDirection="column" gap="sm">
      {jobs.map(j => jobCard(ui, j, act))}
    </Box>
  )
}

// ---------------------------------------------------------------- the whole pane

export function drawDeskPane(
  ui: DeskUI,
  a: { tab: 'talk' | 'work'; s: TalkState; act: DeskActs; jobs: readonly DeskJob[]; workActs: DeskWorkActs; unseen: number; width: number; rows: number; canGlow: boolean },
): RenderElement {
  const { Box } = ui
  return (
    <Box flexDirection="column" gap="md" minHeight={Math.max(10, a.rows - 1)}>
      {header(ui, a.s, a.act, { tab: a.tab, unseen: a.unseen })}
      {a.tab === 'work' ? drawDeskWork(ui, a.jobs, a.workActs) : drawDeskTalk(ui, a.s, a.act, { width: a.width, canGlow: a.canGlow })}
    </Box>
  )
}

/** The desktop app's minimized form: who is replying and how many jobs run. */
export function drawDeskGlance(ui: DeskUI, chats: Chats, busyJobs: number, members: readonly GuestId[]): RenderElement {
  const { Box, Text } = ui
  const state = (id: GuestId): string => (chats[id].some(c => c.status === 'running') ? 'replying' : 'ready')
  return (
    <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
      {members.map(id => (
        <Box key={id} flexDirection="row" alignItems="center" gap="xs">
          <Text color={SEAT_COLOR[id]}>●</Text>
          <Text size="footnote">{`${SEAT_NAME[id]} ${state(id)}`}</Text>
        </Box>
      ))}
      {busyJobs > 0 && (
        <Text size="footnote" dimColor>
          {`${busyJobs} running`}
        </Text>
      )}
    </Box>
  )
}
