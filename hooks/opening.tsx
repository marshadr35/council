// The opening: a line opens into a window, the window splits into one terminal per seat
// (Claude first), each in its colour, and the line-up's name lands under them. Terminal only.

import type { RenderElement } from 'claude-code'

import type { GuestId } from '../types'
import { lineupName } from './lineup'
import { SEAT_COLOR } from './parse'
import type { UI } from './talk'

export const OPENING_FRAMES = 12
export const OPENING_MS = 85
/** Under this many columns the pane just opens. */
export const OPENING_WIDTH = 40

export type Piece = { text: string; color?: string; isBold?: boolean; isDim?: boolean }

const ROWS = 5

/** One frame as rows of coloured pieces, each row the same width, the name's row last. */
export function openingFrame(members: readonly GuestId[], width: number, frame: number): Piece[][] {
  const seats = ['claude' as const, ...members]
  const n = seats.length
  const box = Math.floor((Math.min(width - 4, 70) - (n - 1)) / n)
  const total = box * n + (n - 1)
  const middle = (text: string): string => {
    const left = Math.floor((total - text.length) / 2)
    return `${' '.repeat(Math.max(0, left))}${text}`.padEnd(total)
  }
  const blank: Piece[] = [{ text: ' '.repeat(total) }]
  const rows: Piece[][] = Array.from({ length: ROWS }, () => blank)
  const name = lineupName(members.length).split('').join(' ')

  if (frame <= 1) {
    rows[2] = [{ text: middle('─'.repeat(frame === 0 ? Math.ceil(total * 0.3) : total)), isDim: frame === 0 }]
  } else if (frame <= 4) {
    // One window, three rows tall, then five, then with its walls drawn in.
    const top = frame === 2 ? 1 : 0
    const last = ROWS - 1 - top
    const line = (a: string, fill: string, wall: string, b: string): string =>
      Array.from({ length: total }, (_, x) => (x === 0 ? a : x === total - 1 ? b : frame === 4 && (x + 1) % (box + 1) === 0 ? wall : fill)).join('')
    for (let y = top; y <= last; y++) rows[y] = [{ text: y === top ? line('╭', '─', '┬', '╮') : y === last ? line('╰', '─', '┴', '╯') : line('│', ' ', '│', '│') }]
  } else {
    const hasPrompt = frame >= 6
    for (let y = 0; y < ROWS; y++) {
      rows[y] = seats.flatMap((seat, i): Piece[] => {
        const inner = box - 2
        const text = y === 0 ? `╭${'─'.repeat(inner)}╮` : y === ROWS - 1 ? `╰${'─'.repeat(inner)}╯` : `│${(y === 2 && hasPrompt ? ` ›${frame % 2 === 0 ? '▌' : ' '}` : '').padEnd(inner).slice(0, inner)}│`
        return [...(i === 0 ? [] : [{ text: ' ' }]), { text, color: SEAT_COLOR[seat] }]
      })
    }
  }
  const shown = frame < 7 ? '' : frame === 7 ? name.slice(0, Math.ceil(name.length / 2)) : name
  return [...rows, blank, [{ text: shown === '' ? ' '.repeat(total) : `${' '.repeat(Math.max(0, Math.floor((total - name.length) / 2)))}${shown}`.padEnd(total), isBold: true }]]
}

/** The frame in the middle of the pane. The whole of it is a button: a click skips to the chats. */
export function drawOpening(ui: UI, a: { members: readonly GuestId[]; frame: number; width: number; rows: number; onSkip: () => void }): RenderElement {
  const { Box, Text, Button } = ui
  const rows = openingFrame(a.members, a.width, a.frame)
  const top = Math.max(0, Math.floor((a.rows - rows.length - 1) / 2))
  return (
    <Box flexDirection="column" alignItems="center" height={a.rows} paddingTop={top}>
      {rows.map((row, y) => (
        <Box key={`row-${y}`} flexDirection="row" flexShrink={0}>
          {row.map((p, x) => (
            <Text key={`p-${x}`} color={p.color} bold={p.isBold} dimColor={p.isDim}>
              {p.text}
            </Text>
          ))}
        </Box>
      ))}
      <Box marginTop={1}>
        <Button key="opening-skip" label="skip" plain onPress={a.onSkip}>
          <Text dimColor>skip</Text>
        </Button>
      </Box>
    </Box>
  )
}
