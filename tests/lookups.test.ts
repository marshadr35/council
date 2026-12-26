import { expect, test } from 'claude-code/testing'

import { CODEX_INFO_SCRIPT, meterOf, nearestLevel, parseAgyFamilies, parseAgyTable, parseAgyUsage, parseCodexChats, parseCodexLimits, parseCodexModels, usageLines } from '../hooks/lookups'

// Shapes recorded from codex-cli 0.169.0 and agy 1.5.19 on 28 Nov 2026; every title here is made up.
const NOW = 1_795_862_000_000
const H = 3_600_000
const D = 24 * H

const LIMITS = {
  rateLimits: {
    limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1_795_880_285 },
    secondary: { usedPercent: 18, windowDurationMins: 10080, resetsAt: 1_796_402_673 },
    credits: { hasCredits: false, unlimited: false, balance: '0' },
    planType: 'plus',
  },
}

test('Codex limits: 5-hour and weekly used, the plan named', async () => {
  const u = parseCodexLimits(LIMITS, NOW)
  expect(u?.plan).toBe('Plus')
  expect(u?.windows.map(w => [w.short, w.usedPercent])).toEqual([
    ['5h', 0],
    ['wk', 18],
  ])
  if (u === null) throw new Error('no usage')
  expect(meterOf(u)).toEqual({ text: 'wk 18%', color: 'inactive' })
  const first = u.windows[0]
  if (first === undefined) throw new Error('no window')
  expect(meterOf({ ...u, windows: [{ ...first, usedPercent: 80 }] })).toEqual({ text: '5h 80%', color: 'warning' })
  expect(meterOf({ ...u, windows: [{ ...first, usedPercent: 95 }] }).color).toBe('error')
  expect(usageLines('gpt', u, 31_200, NOW)).toEqual(['Usage · Plus plan', '5 hours    ░░░░░░░░   0%  resets in 5 h', 'This week  █░░░░░░░  18%  resets in 6 d', 'This chat  31.2k tokens'])
  // The session's tokens, which the header used to show, close the note.
  expect(usageLines('gpt', u, 31_200, NOW, 61_500).at(-1)).toBe('Session    61.5k tokens')
  // No finished reply yet: no "This chat" line, rather than "0 tokens".
  expect(usageLines('gpt', u, 0, NOW)).toEqual(['Usage · Plus plan', '5 hours    ░░░░░░░░   0%  resets in 5 h', 'This week  █░░░░░░░  18%  resets in 6 d'])
  expect(parseCodexLimits({ nothing: true }, NOW)).toBeNull()
})

test('Codex models: hidden ones dropped, ultra left out of efforts', async () => {
  const effort = (e: string): { reasoningEffort: string; description: string } => ({ reasoningEffort: e, description: `${e} words` })
  const models = parseCodexModels({
    data: [
      { id: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', description: 'Fast, go-to model for coding and everyday work.', hidden: false, supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map(effort), isDefault: true },
      { id: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra', description: 'Thinks longer.', hidden: false, supportedReasoningEfforts: ['low', 'high'].map(effort), isDefault: false },
      { id: 'gpt-reserve', displayName: 'GPT-Reserve', description: 'Hidden.', hidden: true, supportedReasoningEfforts: [], isDefault: false },
    ],
  })
  expect(models.map(m => m.id)).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra'])
  expect(models[0]?.label).toBe('GPT-6.2-Sol')
  expect(models[0]?.detail).toBe('Fast, go-to model for coding and everyday work.')
  expect(models[0]?.efforts.map(e => e.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  expect(models[0]?.efforts[0]?.detail).toBe('low words')
  expect(models.map(m => m.isDefault)).toEqual([true, false])
  expect(parseCodexModels(null)).toEqual([])
})

test('a level a model lacks drops to its nearest, the lower one on a tie', () => {
  expect(nearestLevel('xhigh', ['low', 'medium', 'high'])).toBe('high')
  expect(nearestLevel('low', ['medium', 'high'])).toBe('medium')
  expect(nearestLevel('high', ['medium', 'xhigh'])).toBe('medium')
  expect(nearestLevel('max', ['low', 'medium', 'high', 'xhigh'])).toBe('xhigh')
})

test('Codex chats: sub-agent, ephemeral and council job runs dropped; council chats titled', async () => {
  const s = (ms: number): number => Math.round(ms / 1000)
  const t = (id: string, preview: string, ago: number, more: Record<string, unknown> = {}): Record<string, unknown> => ({
    id,
    name: '',
    preview,
    cwd: 'C:\\Users\\me\\proj',
    updatedAt: s(NOW - ago),
    ephemeral: false,
    parentThreadId: null,
    source: 'vscode',
    ...more,
  })
  const items = parseCodexChats(
    {
      data: [
        t('t-garden', 'Plan the garden beds for spring\nwith tomatoes', 3 * D, { cwd: 'C:\\Users\\me\\garden' }),
        t('t-sub', 'a sub-agent task', 0, { parentThreadId: 't-garden' }),
        t('t-eph', 'quick one', 0, { ephemeral: true }),
        t('t-helper', 'Task from the person (the human who owns this computer), sent to you from Claude Code: fix it', 0),
        t('t-seat', 'You are GPT, one of three seats (GPT, Gemini, Claude) at a roundtable', 0),
        t('t-brain', 'You are the reasoning engine of a helper agent running inside Claude Code', 0),
        t('t-council', '[How this conversation works]\nYou are GPT, talking inside Claude Code', 5 * H, { source: 'exec' }),
        t('t-old-council', '[How this conversation works]\nYou are GPT, talking inside Claude Code', 9 * D, { source: 'exec' }),
        t('t-script', 'Say four', 10 * 60_000, { source: 'exec' }),
        t('t-named', 'help me with a budget', 30 * 60_000, { name: 'Budget sheet', cwd: 'C:\\Users\\me\\money' }),
      ],
    },
    NOW,
    [{ id: 't-council', title: 'retry backoff', at: NOW - 5 * H }],
  )
  expect(items.map(i => i.label)).toEqual(['Budget sheet', 'retry backoff', 'Plan the garden beds for spring', 'Council chat'])
  expect(items.map(i => i.detail)).toEqual(['money · 30 m', 'proj · 5 h', 'garden · 3 d', 'proj · 9 d'])
  expect(items.map(i => i.value)).toEqual(['t-named', 't-council', 't-garden', 't-old-council'])
  // thread/list leaves exec runs out unless asked; council's lane chats are exec runs.
  expect(CODEX_INFO_SCRIPT).toContain("sourceKinds: ['cli', 'vscode', 'appServer', 'exec']")
})

test('agy usage: the Gemini group as % used', async () => {
  const out = JSON.stringify({
    conversation_id: '',
    status: 'SUCCESS',
    response: 'Gemini Models\tWeekly Limit Remaining\t86%\n',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.857, reset_time: '2026-12-03T11:06:46Z' },
              { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.99, reset_time: '2026-11-28T15:17:10Z' },
            ],
          },
          { name: 'Claude and GPT models', buckets: [{ id: 'other-weekly', window: 'weekly', remaining_fraction: 0.5, reset_time: '1970-01-01T00:00:00Z' }] },
        ],
      },
    },
  })
  const u = parseAgyUsage(out, NOW)
  expect(u?.plan).toBeNull()
  expect(u?.windows.map(w => [w.short, w.usedPercent])).toEqual([
    ['5h', 1],
    ['wk', 14],
  ])
  expect(u?.windows[1]?.resetsAt).toBe(Date.parse('2026-12-03T11:06:46Z'))
  expect(parseAgyUsage('not json', NOW)).toBeNull()
})

test('agy models: five Gemini families with their efforts', async () => {
  const ids = [
    'gemini-4-neon-high',
    'gemini-4-neon-xhigh',
    'gemini-4-neon-medium',
    'gemini-4-neon-low',
    'gemini-4-carbon-medium',
    'gemini-4-carbon-high',
    'gemini-4-carbon-low',
    'gemini-4-argon-medium',
    'gemini-4-argon-high',
    'gemini-4-argon-low',
    'gemini-4-hydrogen-high',
    'gemini-4-hydrogen-xhigh',
    'gemini-4-hydrogen-medium',
    'gemini-4-hydrogen-low',
    'gemini-pro-orchestrator-neon',
    'gemini-pro-orchestrator',
    'gemini-3.8-flash-high',
    'gemini-3.8-flash-medium',
    'gemini-3.8-flash-low',
    'claude-opus-5-5-low',
    'gpt-oss-120b-medium',
  ]
  // agy's own labels: "Gemini 4 Neon (High)", "Gemini 4 Neon (XHigh)", "Orchestrator (Neon)".
  const title = (w: string): string => (w === 'xhigh' ? 'XHigh' : w.charAt(0).toUpperCase() + w.slice(1))
  const label = (id: string): string => {
    const m = /^(.*)-(low|medium|high|xhigh)$/.exec(id)
    const words = (m?.[1] ?? id).split('-').map(title).join(' ')
    return m ? `${words} (${title(m[2] ?? '')})` : words
  }
  const families = parseAgyFamilies(['Fetching available models...', ...ids.map(id => `${id}\t${label(id)}`)].join('\r\n'))
  expect(families.map(f => f.id)).toEqual(['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-4-hydrogen', 'gemini-3.8-flash'])
  expect(families[0]?.efforts).toEqual(['low', 'medium', 'high', 'xhigh'])
  expect(families[1]?.efforts).toEqual(['low', 'medium', 'high'])
  expect(families.map(f => f.label)).toEqual(['Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 4 Argon', 'Gemini 4 Hydrogen', 'Gemini 3.8 Flash'])
})

test('agy chat table: cut at the header columns; running chats dropped', async () => {
  const now = new Date(2026, 10, 28, 13, 20).getTime()
  const table = [
    'Saved conversations: 4 (total 12.0 MB)',
    '',
    'ID                                    SIZE      MODIFIED          STATUS  TITLE',
    '11111111-2222-4333-8444-555555555555  2.1 MB    2026-11-28 10:20  idle    Plan the garden beds',
    '66666666-7777-4888-9999-aaaaaaaaaaaa  640.0 KB  2026-11-25 09:00  idle    日本語のメモ about tea',
    'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff  1.0 MB    2026-11-28 13:19  running Busy one',
    'cccccccc-dddd-4eee-8fff-000000000000  3.3 MB    2026-11-27 13:20  idle    How this conversation works',
    '',
    'Showing 4 of 4 conversations (use --limit 0 to show all).',
  ].join('\n')
  const items = parseAgyTable(table, now, [{ id: 'cccccccc-dddd-4eee-8fff-000000000000', title: 'retry backoff', at: now - D }])
  expect(items.map(i => i.label)).toEqual(['Plan the garden beds', 'retry backoff', '日本語のメモ about tea'])
  expect(items.map(i => i.detail)).toEqual(['3 h', '24 h', '3 d'])
  expect(parseAgyTable('no table here', now, [])).toEqual([])
})
