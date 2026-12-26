import { expect, test } from 'claude-code/testing'

import {
  buildArgv,
  chatPrompt,
  checkPrompt,
  contextBlock,
  describeCall,
  geminiChoice,
  helperPrompt,
  lineSplitter,
  PID_HELLO,
  maskSecrets,
  parseAgy,
  parseBrainReply,
  parseCodex,
  parseJsonLine,
  renderTranscript,
  sharedNote,
  shortCommand,
  tablePrompt,
  tableRecord,
} from '../hooks/parse'
import type { GuestEvent } from '../hooks/parse'
import { AGY, CODEX_ASK, engine, PANE_MOUNT, RUN, stdins } from './kit'

const CODEX_TOOL = [
  '{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"\\"C:\\\\Program Files\\\\PowerShell\\\\pwsh.exe\\" -NoProfile -Command \'Get-ChildItem -Force -File\'","aggregated_output":"","exit_code":null,"status":"in_progress"}}',
  '{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"\\"C:\\\\Program Files\\\\PowerShell\\\\pwsh.exe\\" -NoProfile -Command \'Get-ChildItem -Force -File\'","aggregated_output":"a\\r\\n","exit_code":0,"status":"completed"}}',
].join('\n')

const events = (text: string, parse: (o: Record<string, unknown>) => GuestEvent[]): GuestEvent[] =>
  text.split('\n').flatMap(l => {
    const o = parseJsonLine(l)
    return o === null ? [] : parse(o)
  })

test('Codex lines read as thread, message and commands', async () => {
  expect(events(CODEX_ASK, parseCodex)).toEqual([
    { kind: 'thread', id: '01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5' },
    { kind: 'say', text: 'four' },
    { kind: 'usage', input: 30750, output: 5 },
  ])
  expect(events(CODEX_TOOL, parseCodex)).toEqual([
    { kind: 'action', text: 'ran Get-ChildItem -Force -File', phase: 'start' },
    { kind: 'action', text: 'ran Get-ChildItem -Force -File', phase: 'done' },
  ])
  expect(parseCodex({ type: 'turn.failed', error: { message: 'usage limit reached' } })).toEqual([{ kind: 'error', text: 'usage limit reached' }])
})

test('agy lines read as conversation, tool, pieces and result', async () => {
  const ev = events(AGY, parseAgy)
  expect(ev[0]).toEqual({ kind: 'thread', id: 'fce67ac9-d2ea-4c5a-9032-2f7ba341f78a' })
  expect(ev[1]).toEqual({ kind: 'action', text: 'ran Get-ChildItem -File | Select-Object Name', phase: 'start' })
  expect(ev[2]).toEqual({ kind: 'delta', key: 's3', text: 'There are ' })
  expect(ev[4]).toEqual({ kind: 'usage', input: 11209, output: 5028 })
  expect(ev[5]).toEqual({ kind: 'result', text: 'There are 15 files.\n', structured: { done: true, say: 'x' } })
  expect(parseAgy({ event: 'result', result: { status: 'ERROR', error: 'quota' } })).toEqual([{ kind: 'error', text: 'quota' }])
})

test('a stream split mid-line still yields whole lines', async () => {
  const s = lineSplitter()
  expect(s.push('{"a":1}\r\n{"b"')).toEqual(['{"a":1}'])
  expect(s.push(':2}\n')).toEqual(['{"b":2}'])
  expect(s.push('{"c":3}')).toEqual([])
  expect(s.end()).toEqual(['{"c":3}'])
})

test('commands lose their shell wrapper', async () => {
  expect(shortCommand('"C:\\Program Files\\PowerShell\\pwsh.exe" -NoProfile -Command \'Get-ChildItem\'')).toBe('Get-ChildItem')
  expect(shortCommand('/bin/bash -lc "npm test"')).toBe('npm test')
})

test('argv: Codex reads stdin and resumes by id; agy takes the prompt as an argument', async () => {
  const codex = buildArgv(['node', 'codex.js'], { guest: 'gpt', mode: 'ask', prompt: 'hi', threadId: 't-1', schemaPath: null, effort: null })
  expect(codex.argv).toEqual(['node', 'codex.js', 'exec', 'resume', '--json', '--skip-git-repo-check', '-c', 'sandbox_mode=read-only', '-c', 'approval_policy=never', 't-1', '-'])
  expect(codex.input).toBe('hi')
  const brain = buildArgv(['node', 'codex.js'], { guest: 'gpt', mode: 'brain', prompt: 'p', threadId: null, schemaPath: 'C:\\s.json', effort: null })
  expect(brain.argv).not.toContain('--ephemeral')
  expect(brain.argv.slice(-3)).toEqual(['--output-schema', 'C:\\s.json', '-'])
  const agy = buildArgv(['agy.exe'], { guest: 'gemini', mode: 'work', prompt: 'do it', threadId: 'c-9', schemaPath: null, effort: 'low' })
  expect(agy.argv).toEqual(['agy.exe', '-p', 'do it', '--output-format', 'stream-json', '--conversation', 'c-9', '--mode', 'accept-edits', '--effort', 'low'])
  expect(agy.input).toBeUndefined()
})

test('the brain reads a transcript and turns a reply into tool calls', async () => {
  const text = renderTranscript(
    [
      { role: 'user', content: 'Summarise README.md' },
      { role: 'assistant', content: [{ type: 'text', text: 'Reading it.' }, { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'C:\\r\\README.md' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: [{ type: 'text', text: '# Hello' }] }] },
    ],
    10_000,
  )
  expect(text).toBe('[FROM CLAUDE, THE MAIN AGENT]\nSummarise README.md\n\n[AGENT SAID]\nReading it.\n\n[AGENT CALLED Read · id tu1]\n{"file_path":"C:\\\\r\\\\README.md"}\n\n[RESULT of tu1]\n# Hello')

  const names = new Set(['Read', 'Bash'])
  const move = parseBrainReply(undefined, '{"say":"Reading.","calls":[{"tool":"Read","input_json":"{\\"file_path\\":\\"C:\\\\\\\\a.md\\"}"},{"tool":"Nope","input_json":"{}"}],"done":false}', names)
  expect(move.calls).toEqual([{ tool: 'Read', input: { file_path: 'C:\\a.md' } }])
  expect(move.problems).toEqual(['unknown tool "Nope"'])
  expect(move.done).toBe(false)
  const prose = parseBrainReply(undefined, 'I think it is fine.', names)
  expect(prose.done).toBe(true)
  expect(prose.say).toBe('I think it is fine.')
})

test('every message tells the guest who wrote it', async () => {
  const first = chatPrompt({ guest: 'gpt', from: 'person', text: 'hi', cwd: 'C:\\p', isFirst: true })
  expect(first.startsWith('[How this conversation works]\nYou are GPT')).toBe(true)
  expect(first).toContain('the human who owns this computer')
  expect(first.endsWith('From the person:\nhi')).toBe(true)
  expect(chatPrompt({ guest: 'gpt', from: 'person', text: 'again', cwd: 'C:\\p', isFirst: false })).toBe('From the person:\nagain')
  expect(chatPrompt({ guest: 'gemini', from: 'claude', text: 'q', cwd: 'C:\\p', isFirst: false })).toBe("From Claude (asking on the person's behalf):\nq")
  expect(helperPrompt('do x', 'C:\\w', true, 'claude').startsWith('Task from Claude')).toBe(true)
  expect(helperPrompt('do x', 'C:\\w', true, 'person').startsWith('Task from the person')).toBe(true)
  expect(tablePrompt({ seat: 'gpt', question: 'q', cwd: 'C:\\p', round: 1, rounds: 2, others: [], own: null, askedBy: 'person' })).toContain('asked by the person')
  expect(tableRecord({ question: 'q', cwd: 'C:\\p', startedAt: 'x', askedBy: 'claude', rounds: [] })).toContain('asked by Claude')
  expect(describeCall('Read', { file_path: 'C:\\lab\\docs\\README.md' })).toBe('read …/docs/README.md')
  expect(describeCall('Bash', { command: 'git status' })).toBe('ran git status')
})

test('Gemini settings from 0.4 become a family and an effort', async () => {
  expect(geminiChoice({ effort: null, model: 'gemini-4-carbon-high' })).toEqual({ family: 'gemini-4-carbon', effort: 'high' })
  expect(geminiChoice({ effort: 'low', model: 'gemini-4-carbon-high' })).toEqual({ family: 'gemini-4-carbon', effort: 'low' })
  expect(geminiChoice({ effort: 'xhigh', model: 'gemini-4-neon' })).toEqual({ family: 'gemini-4-neon', effort: 'xhigh' })
  expect(geminiChoice({ effort: null, model: 'gemini-3.8-flash-medium' })).toEqual({ family: 'gemini-3.8-flash', effort: 'medium' })
  expect(geminiChoice({ effort: null, model: null })).toEqual({ family: null, effort: null })
  const agy = buildArgv(['agy.exe'], { guest: 'gemini', mode: 'ask', prompt: 'p', threadId: null, schemaPath: null, effort: 'low', model: 'gemini-4-carbon' })
  expect(agy.argv.join(' ')).toContain('--effort low --model gemini-4-carbon')
})

test("what leaves Claude's conversation is masked, cut and labelled", async () => {
  const key = 'sk-proj-' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'
  expect(maskSecrets(`use ${key} or mail me@example.com`)).toBe('use [hidden] or mail [hidden]')
  expect(maskSecrets('OPENAI_API_KEY=abc123\nnext')).toBe('[hidden]\nnext')
  expect(maskSecrets('ghp_' + 'x1'.repeat(18))).toBe('[hidden]')
  expect(maskSecrets('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0')).toBe('[hidden]')
  // Shell exports, lowercase config names, YAML and JSON keys; ordinary words that hold "key" or "token" stay.
  expect(maskSecrets('export DB_PASSWORD=hunter2\nok')).toBe('[hidden]\nok')
  expect(maskSecrets('aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')).toBe('[hidden]')
  expect(maskSecrets('  api_key: abc')).toBe('[hidden]')
  expect(maskSecrets('"github_token": "x1y2"')).toBe('[hidden]')
  expect(maskSecrets('keyboard = qwerty\ntokenizer = new Tokenizer()')).toBe('keyboard = qwerty\ntokenizer = new Tokenizer()')
  expect(maskSecrets('thisIsAVeryLongCamelCaseIdentifierNameOk stays')).toBe('thisIsAVeryLongCamelCaseIdentifierNameOk stays')
  expect(maskSecrets('session 8c6754b8-e6c4-49f9-b396-7caea822974a in C:/Users/me/AppData/Local/Temp/claude/0dc55c0ccf2ca908')).toBe('session 8c6754b8-e6c4-49f9-b396-7caea822974a in C:/Users/me/AppData/Local/Temp/claude/0dc55c0ccf2ca908')

  const short = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i} said something` }))
  const ctx = contextBlock(short)
  expect(ctx.startsWith("[Context: the person's recent conversation with Claude, the last 6 messages, shortened]")).toBe(true)
  expect(ctx).not.toContain('m1 said')
  expect(ctx).toContain('Person: m2 said something')
  expect(ctx).toContain('Claude: m7 said something')
  const long = Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i} ` + 'x'.repeat(2000) }))
  const cut = contextBlock(long)
  expect(cut.length).toBeLessThanOrEqual(6000)
  expect(cut).toContain('Claude: m7 ')
  expect(cut).not.toContain('x'.repeat(1300))

  const check = checkPrompt({ question: 'is this right?', answer: 'y'.repeat(7000) })
  expect(check.startsWith("Claude just answered me. Check its answer: what's wrong or missing, and what you'd do differently. Be brief.")).toBe(true)
  expect(check).toContain('is this right?')
  expect(check.length).toBeLessThan(6400)
  expect(sharedNote({ guest: 'gpt', asked: 'is this right?\nmore', reply: 'yes' })).toBe('The person shared GPT\'s reply from the Council pane (asked: "is this right?"):\n\nyes')
})

// ---------------------------------------------------------------- through the engine's hooks

test('/ask gpt answers, and the next /ask continues the same conversation', async ($, on) => {
  const spawned: string[][] = []
  engine(on, spawned, () => CODEX_ASK)
  await $.session.start({ cwd: 'C:\\proj', surface: 'terminal', isInteractive: true })

  const first = await $.command.run({ ...RUN, command: 'ask', args: 'gpt what is 2+2?' })
  expect(first.text).toMatch(/^GPT \(Codex\) answered in \d+s \(new conversation\):\n\nfour$/)
  // The preload names the process, so Stop can end what Codex started too.
  expect(spawned[0]?.slice(0, 5)).toEqual(['C:\\node\\node.exe', '--import', PID_HELLO, 'C:\\AppData\\npm\\node_modules\\@openai\\codex\\bin\\codex.js', 'exec'])
  expect(spawned[0]).not.toContain('resume')
  expect(stdins[0]?.startsWith('[How this conversation works]')).toBe(true)
  expect(stdins[0]?.endsWith('From the person:\nwhat is 2+2?')).toBe(true)

  const second = await $.command.run({ ...RUN, command: 'ask', args: 'gpt and times 3?' })
  expect(second.text).toMatch(/continuing its conversation/)
  expect(spawned[1]?.slice(4, 6)).toEqual(['exec', 'resume'])
  expect(spawned[1]).toContain('01a22095-1ec4-72a0-b1f5-e0ec6a0b62c5')
  expect(stdins[1]).toBe('From the person:\nand times 3?')

  // Both questions and answers are in GPT's lane; the token total moved from the header to /usage.
  const ui = await $.ui.mount(PANE_MOUNT)
  expect((await ui.findAll({ type: 'Text', text: 'what is 2+2?' })).length).toBe(1)
  expect((await ui.findAll({ type: 'Text', text: 'and times 3?' })).length).toBe(1)
  expect((await ui.findAll({ type: 'Markdown' })).length).toBe(2)
  expect(await ui.find({ type: 'Text', text: /^GPT 61\.5k/ })).toBeUndefined()
  expect(await ui.find({ type: 'Input', key: 'say-all' })).toBeDefined()
  await ui.unmount()
})

test('a roundtable shows on the Work tab as one card with a chip per seat', async ($, on) => {
  const spawned: string[][] = []
  const clock = engine(on, spawned, argv => (argv[0] === 'C:\\Local\\agy\\bin\\agy.exe' ? AGY : CODEX_ASK))
  const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  on('model.fork', () => ({ value: { isAnswered: true, text: 'Claude thinks so.', usage } as never }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: 'C:\\proj', surface: 'terminal', isInteractive: true })

  await $.command.run({ ...RUN, command: 'roundtable', args: '1 tabs or spaces?' })
  for (let i = 0; i < 10; i++) await clock.advance(100)
  expect(spawned.length).toBe(2)
  expect(stdins[0]).toContain('asked by the person')

  const ui = await $.ui.mount(PANE_MOUNT)
  expect(await ui.find({ type: 'Text', text: 'Roundtable' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'tabs or spaces?' })).toBeDefined()
  expect((await ui.findAll({ type: 'Text', text: /^(Claude|GPT|Gemini) $/ })).length).toBe(3)
  expect(await ui.find({ type: 'Text', text: /^⎿ .*record saved as roundtable-.*· sent to Claude$/ })).toBeDefined()
  await ui.unmount()
})

test('a council:gpt step is answered by GPT, as tool calls Claude Code runs', async ($, on) => {
  const spawned: string[][] = []
  const move = JSON.stringify({ say: 'Reading the README.', calls: [{ tool: 'Read', input_json: '{"file_path":"C:\\\\proj\\\\README.md"}' }], done: false })
  engine(on, spawned, () => `{"type":"thread.started","thread_id":"x"}\n${JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: move } })}\n`)
  on('agent.list', () => ({ value: [{ id: 'agent-7', description: 'read', type: 'council:gpt', status: 'running', kind: 'local_agent' }] as never }))
  const messages: unknown[] = [{ role: 'user', content: [{ type: 'text', text: 'Summarise README.md' }] }]
  on('session.messages', () => ({ value: [...messages] as never }))
  on('tool.list', () => ({ value: [{ name: 'Read', description: 'Reads a file.', mcp: false, inputSchema: { type: 'object', properties: { file_path: { type: 'string' } } } }] }))
  on('turn.step', async function* () {
    throw new Error('Claude was asked for a council:gpt step')
  })

  await $.session.start({ cwd: 'C:\\proj', surface: 'terminal', isInteractive: true })
  const stream = await $.turn.step({ turnId: 't1', index: 0, model: 'claude-haiku-5-5', messageCount: 1, agentId: 'agent-7' })
  const chunks: unknown[] = []
  for await (const c of stream) chunks.push(c)

  expect(chunks).toEqual([
    { kind: 'text', index: 0, text: 'Reading the README.' },
    { kind: 'tool', index: 1, id: expect.any(String), name: 'Read' },
    { kind: 'input', index: 1, json: '{"file_path":"C:\\\\proj\\\\README.md"}' },
    { kind: 'stop', stopReason: 'tool_use', usage: null },
  ])
  expect(spawned[0]).toContain('--output-schema')
  expect(spawned[0]).not.toContain('resume')

  // The next step continues the same GPT conversation and sends only the new tool result.
  messages.push(
    { role: 'assistant', content: [{ type: 'text', text: 'Reading the README.' }, { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'C:\\proj\\README.md' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: '# Council lab' }] },
  )
  const next = await $.turn.step({ turnId: 't1', index: 1, model: 'claude-haiku-5-5', messageCount: 3, agentId: 'agent-7' })
  for await (const _ of next) {
    // drain
  }
  expect(spawned[1]?.slice(4, 6)).toEqual(['exec', 'resume'])
  expect(spawned[1]).toContain('x')
  expect(stdins[1]?.startsWith('Step 2 of at most 20. Claude Code ran your calls; here is what came back:\n\n[RESULT of tu1]\n# Council lab')).toBe(true)
  expect(stdins[1]).not.toContain('Summarise README.md')
})

test('a finished borrowed brain hands its report back, then closes without asking GPT again', async ($, on) => {
  const spawned: string[][] = []
  const done = JSON.stringify({ say: 'The repo holds a README and math.js with add(a, b).', calls: [], done: true })
  engine(on, spawned, () => `{"type":"thread.started","thread_id":"y"}\n${JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: done } })}\n`)
  on('agent.list', () => ({ value: [{ id: 'agent-9', description: 'read', type: 'council:gpt', status: 'running', kind: 'local_agent' }] as never }))
  const messages: unknown[] = [{ role: 'user', content: [{ type: 'text', text: 'What is in the repo?' }] }]
  on('session.messages', () => ({ value: [...messages] as never }))
  on('tool.list', () => ({ value: [{ name: 'Read', description: 'Reads a file.', mcp: false }] }))

  await $.session.start({ cwd: 'C:\proj', surface: 'terminal', isInteractive: true })
  const first: unknown[] = []
  for await (const c of await $.turn.step({ turnId: 't1', index: 0, model: 'claude-haiku-5-5', messageCount: 1, agentId: 'agent-9' })) first.push(c)
  expect(first).toEqual([
    { kind: 'tool', index: 0, id: expect.any(String), name: 'SubagentHandback' },
    { kind: 'input', index: 0, json: '{"message":"The repo holds a README and math.js with add(a, b)."}' },
    { kind: 'stop', stopReason: 'tool_use', usage: null },
  ])

  messages.push(
    { role: 'assistant', content: [{ type: 'tool_use', id: 'hb1', name: 'SubagentHandback', input: { message: 'x' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'hb1', content: 'delivered' }] },
  )
  const second: unknown[] = []
  for await (const c of await $.turn.step({ turnId: 't1', index: 1, model: 'claude-haiku-5-5', messageCount: 3, agentId: 'agent-9' })) second.push(c)
  expect(second).toEqual([
    { kind: 'text', index: 0, text: 'Report handed back.' },
    { kind: 'stop', stopReason: 'end_turn', usage: null },
  ])
  expect(spawned.length).toBe(1)
})
