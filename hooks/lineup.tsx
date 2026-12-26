// Who is in: the names a person may type after /council, and the picker for when they type none.

import type { RenderElement } from 'claude-code'

import type { GuestId } from '../types'
import type { DeskUI } from './desk'
import { GUESTS, SEAT_COLOR, SEAT_NAME, andList, guestNamed, isOther } from './parse'
import { modelLabel } from './talk'
import type { TalkState, UI } from './talk'

/** Beside Claude: more lanes than this can't be read. */
export const MOST = 3

/** 0.8's two, and what a first run opens with. */
export const FIRST_MEMBERS: readonly GuestId[] = ['gpt', 'gemini']

/** A line-up's name counts Claude: one agent makes two terminals. */
const NAMES = ['', 'biminal', 'triminal', 'quadriminal']
export const lineupName = (n: number): string => NAMES[n] ?? ''

/** In drawing order, each once, anything unknown dropped: what a stored line-up may hold. */
export function seated(v: unknown): GuestId[] {
  const said: unknown[] = Array.isArray(v) ? v : []
  return GUESTS.filter(id => said.includes(id)).slice(0, MOST)
}

/** The agents a bare line-up name opens with: the first ones found here, then any that would complete it. */
const firstOf = (size: number, able: readonly GuestId[]): GuestId[] => {
  const picked = [...new Set([...able, ...GUESTS])].slice(0, size)
  return GUESTS.filter(id => picked.includes(id))
}

export type LineupAsk = { kind: 'open'; members: GuestId[] } | { kind: 'pick'; ticked: GuestId[] | null } | { kind: 'tab'; tab: 'talk' | 'work' } | { kind: 'wrong'; why: string }

const SIZE: Record<string, number> = { bi: 1, biminal: 1, tri: 2, triminal: 2, threeway: 2, quad: 3, quadriminal: 3, quadrimal: 3 }

/**
 * What `/council <args>` asks for. `biminal gpt`, `triminal`, `triminal gemini commandcode`,
 * `quad`, or agent names alone; nothing, or `biminal` with no name, opens the picker. `able` are the agents found here.
 */
export function parseLineup(args: string, able: readonly GuestId[] = []): LineupAsk {
  const words = args.trim().toLowerCase().split(/[\s,+]+/).filter(w => w !== '' && w !== 'and' && w !== 'with')
  const first = words[0]
  if (first === undefined || first === 'pick') return { kind: 'pick', ticked: null }
  if (first === 'talk' || first === 'work') return { kind: 'tab', tab: first }
  const size = SIZE[first]
  const rest = size === undefined ? words : words.slice(1)
  const named: GuestId[] = []
  for (const w of rest) {
    const id = guestNamed(w)
    if (id === null) return { kind: 'wrong', why: `I don't know "${w}". The agents are ${andList(able.length > 0 ? able : GUESTS)}.` }
    if (!named.includes(id)) named.push(id)
  }
  const members = GUESTS.filter(id => named.includes(id))
  if (members.length > MOST) return { kind: 'wrong', why: `${MOST} agents at most beside Claude; you named ${members.length}.` }
  if (size === undefined) return { kind: 'open', members }
  const name = lineupName(size)
  if (members.length === size) return { kind: 'open', members }
  if (members.length === 0) return size === 1 ? { kind: 'pick', ticked: [] } : { kind: 'open', members: firstOf(size, able) }
  return { kind: 'wrong', why: `A ${name} is Claude and ${size === 1 ? 'one agent' : size === 2 ? 'two agents' : 'three agents'}; you named ${members.length}.` }
}

/** What a key does in the picker with the ring on `at`; null lets it go on as any key does. */
export function lineupKey(key: string, at: string): GuestId | 'open' | null {
  const row = GUESTS.find(id => at === `tick-${id}`)
  if (key === 'space' || key === ' ') return row ?? null
  return key === 'return' && at !== 'lineup-cancel' ? 'open' : null
}

export type LineupActs = { tick(id: GuestId): void; open(): void; cancel(): void }
type LineupView = { ticked: readonly GuestId[]; s: Pick<TalkState, 'settings' | 'models' | 'missing'> }

/** Why an agent can't be ticked, in a few words. */
const reasonOf = (why: string): string => (/not found/.test(why) ? 'not installed here' : why)
const summary = (ticked: readonly GuestId[]): string => (ticked.length === 0 ? 'Tick at least one' : `${andList(['Claude', ...ticked.map(id => SEAT_NAME[id])])} · ${lineupName(ticked.length)}`)

/** The picker's rows: the first three always, any other once it is installed. */
const rowsOf = (missing: LineupView['s']['missing']): GuestId[] => GUESTS.filter(id => !isOther(id) || missing[id] === null)
/** The rest, so a person learns they would work too. */
function alsoWorks(missing: LineupView['s']['missing']): string {
  const rest = GUESTS.filter(id => isOther(id) && missing[id] !== null).map(id => SEAT_NAME[id])
  return rest.length === 0 ? '' : `Once installed: ${andList(rest)} too.`
}

/** The picker in the terminal: a row per agent, then Open. */
export function drawLineup(ui: UI, a: LineupView, act: LineupActs, size: { width: number; rows: number }): RenderElement {
  const { Box, Text, Button } = ui
  const room = Math.max(20, size.width - 4)
  return (
    <Box flexDirection="column" height={size.rows} paddingX={2} paddingY={1}>
      <Text bold>Who's in?</Text>
      <Box flexDirection="column" marginTop={1}>
        {rowsOf(a.s.missing).map(id => {
          const why = a.s.missing[id]
          const isOn = a.ticked.includes(id)
          const label = modelLabel(id, a.s)
          const detail = why !== null ? reasonOf(why) : label === SEAT_NAME[id] ? '' : label
          const head = `${isOn ? '[x]' : '[ ]'} ${SEAT_NAME[id].padEnd(11)}`
          return (
            <Box key={`tick-row-${id}`} flexShrink={0} width={room}>
              <Button key={`tick-${id}`} label={SEAT_NAME[id]} plain onPress={() => act.tick(id)}>
                <Text color={why !== null ? undefined : isOn ? SEAT_COLOR[id] : undefined} bold={isOn} dimColor={why !== null}>
                  {head}
                </Text>
                {detail !== '' && <Text dimColor>{`  ${detail.slice(0, Math.max(0, room - head.length - 2))}`}</Text>}
              </Button>
            </Box>
          )
        })}
      </Box>
      {alsoWorks(a.s.missing) !== '' && (
        <Box marginTop={1}>
          <Text dimColor wrap="wrap">
            {alsoWorks(a.s.missing)}
          </Text>
        </Box>
      )}
      <Box marginTop={1}>
        <Text color={a.ticked.length === 0 ? 'warning' : undefined} wrap="wrap">
          {summary(a.ticked)}
        </Text>
      </Box>
      <Box flexDirection="row" columnGap={3} marginTop={1}>
        <Button key="lineup-open" label="open" plain onPress={() => act.open()}>
          <Text bold={a.ticked.length > 0} dimColor={a.ticked.length === 0}>
            Open
          </Text>
        </Button>
        <Button key="lineup-cancel" label="cancel" plain onPress={() => act.cancel()}>
          <Text dimColor>cancel</Text>
        </Button>
      </Box>
      <Box marginTop={1}>
        <Text dimColor wrap="wrap">
          ↑↓ move · Space ticks · Enter opens
        </Text>
      </Box>
      <Text dimColor wrap="wrap">
        /council triminal or quadriminal skips this.
      </Text>
    </Box>
  )
}

/** The same picker in the desktop app. */
export function drawDeskLineup(ui: DeskUI, a: LineupView, act: LineupActs): RenderElement {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="column" gap="md" padding="md">
      <Text weight="semibold">Who's in?</Text>
      <Box flexDirection="column" gap="xs" alignItems="flex-start">
        {rowsOf(a.s.missing).map(id => {
          const why = a.s.missing[id]
          const isOn = a.ticked.includes(id)
          const label = modelLabel(id, a.s)
          return (
            <Button key={`tick-${id}`} label={SEAT_NAME[id]} variant={isOn ? 'primary' : 'secondary'} dimColor={why !== null} onPress={() => act.tick(id)}>
              <Text color={why === null ? SEAT_COLOR[id] : undefined}>{isOn ? '✓ ' : '● '}</Text>
              {SEAT_NAME[id]}
              <Text dimColor>{`  ${why !== null ? reasonOf(why) : label === SEAT_NAME[id] ? '' : label}`}</Text>
            </Button>
          )
        })}
      </Box>
      {alsoWorks(a.s.missing) !== '' && (
        <Text size="footnote" dimColor>
          {alsoWorks(a.s.missing)}
        </Text>
      )}
      <Text size="footnote" dimColor>
        {summary(a.ticked)}
      </Text>
      <Box flexDirection="row" gap="sm">
        <Button key="lineup-open" label="Open" variant="primary" dimColor={a.ticked.length === 0} onPress={() => act.open()} />
        <Button key="lineup-cancel" label="Cancel" dimColor onPress={() => act.cancel()} />
      </Box>
    </Box>
  )
}
