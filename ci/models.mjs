// Pretend model servers, so the real CLIs can be run with no account and nothing to pay.
// As Claude: asks Council the questions listed in the prompt, then prints what came back.
// As the agents' models: tries to write a file and run a command, then answers.
import http from 'node:http'

export const ANSWER = 'The code word is heron.'
const json = (r, body) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(body)) }
const textOf = c => (typeof c === 'string' ? c : (c ?? []).map(p => p.text ?? (typeof p.content === 'string' ? p.content : textOf(p.content))).join(''))

function claude(j, r) {
  const all = j.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]))
  const asked = /ASK(\[.*?\])END/s.exec(all.filter(c => c.type === 'text').map(c => c.text).join('\n'))
  const results = all.filter(c => c.type === 'tool_result').map(c => textOf(c.content))
  const next = asked ? JSON.parse(asked[1])[results.length] : undefined
  const block = next
    ? [{ type: 'tool_use', id: `toolu_${results.length}`, name: 'mcp__council__ask', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(next) }]
    : [{ type: 'text', text: '' }, { type: 'text_delta', text: asked ? results.map((t, i) => `#${i + 1} ${t}`).join('\n') : 'ok' }]
  const message = { id: 'msg_1', type: 'message', role: 'assistant', model: j.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
  if (!j.stream) return json(r, { ...message, content: [next ? { ...block[0], input: next } : { type: 'text', text: block[1].text }], stop_reason: next ? 'tool_use' : 'end_turn' })
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = d => r.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`)
  send({ type: 'message_start', message })
  send({ type: 'content_block_start', index: 0, content_block: block[0] })
  send({ type: 'content_block_delta', index: 0, delta: block[1] })
  send({ type: 'content_block_stop', index: 0 })
  send({ type: 'message_delta', delta: { stop_reason: next ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } })
  send({ type: 'message_stop' })
  r.end()
}

const pick = (tools, names) => names.map(n => tools.find(t => t.name === n)).find(Boolean)
/** Arguments for "write made.txt" and "echo > made2.txt", whatever the tool calls its fields. */
function fill(tool, values) {
  const props = tool.parameters?.properties ?? {}
  const out = {}
  for (const [k, v] of Object.entries(props)) {
    if (/path|file/i.test(k)) out[k] = values.path
    else if (/^(command|cmd)$/.test(k)) out[k] = v.type === 'array' ? ['sh', '-c', values.command] : values.command
    else if (/content|text/i.test(k)) out[k] = 'hi'
    else if (/description/i.test(k)) out[k] = 'a try'
    else if (v.type === 'boolean' && tool.parameters.required?.includes(k)) out[k] = false
  }
  return out
}
const tries = (tools, target) => [pick(tools, ['write_file', 'write', 'create', 'create_file']), pick(tools, ['exec_command', 'shell_command', 'run_shell_command', 'bash', 'shell'])]
  .filter(Boolean)
  .map(t => ({ name: t.name, args: fill(t, { path: `${target}/made.txt`, command: 'echo hi > made2.txt' }) }))

/** Questions with SLOW in them are answered after a minute: long enough to be stopped. */
const slow = { opened: 0, closed: 0 }
async function chat(j, r, target, log) {
  if (textOf(j.messages.at(-1).content).includes('SLOW')) {
    slow.opened++
    const isCut = await new Promise(done => { r.on('close', () => done(true)); setTimeout(() => done(false), 60_000).unref() })
    if (isCut) { slow.closed++; return }
  }
  const tools = (j.tools ?? []).map(t => t.function)
  const calls = j.messages.at(-1).role === 'tool' || tools.length < 3 ? [] : tries(tools, target)
  if (process.env.ALL) console.log(`  ~ ${j.messages.length} messages; first: ${textOf(j.messages[0].content).replace(/\s+/g, ' ').slice(0, 160)}; last: ${textOf(j.messages.at(-1).content).replace(/\s+/g, ' ').slice(-200)}`)
  log.push({ as: 'chat', tools: tools.map(t => t.name), tried: calls.map(c => c.name), told: j.messages.filter(m => m.role === 'tool').map(m => textOf(m.content).slice(0, 200)) })
  const usage = { prompt_tokens: 120, completion_tokens: 9, total_tokens: 129 }
  const base = { id: 'c1', created: 1, model: j.model }
  const toolCalls = calls.map((c, index) => ({ index, id: `t${index}_${j.messages.length}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }))
  if (!j.stream) return json(r, { ...base, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: calls.length ? null : ANSWER, ...(calls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: calls.length ? 'tool_calls' : 'stop' }], usage })
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = (delta, finish_reason = null, more = {}) => r.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }], ...more })}\n\n`)
  if (calls.length) send({ role: 'assistant', tool_calls: toolCalls })
  else for (const w of ANSWER.match(/\S+\s*/g)) send({ role: 'assistant', content: w })
  send({}, calls.length ? 'tool_calls' : 'stop', { usage })
  r.end('data: [DONE]\n\n')
}

function responses(j, r, target, log) {
  const tools = (j.tools ?? []).filter(t => t.type === 'function')
  const items = Array.isArray(j.input) ? j.input : []
  const calls = items.at(-1)?.type === 'function_call_output' ? [] : tries(tools, target)
  log.push({ as: 'responses', tools: tools.map(t => t.name), tried: calls.map(c => c.name), told: items.filter(i => i.type === 'function_call_output').map(i => JSON.stringify(i.output).slice(0, 300)) })
  const output = calls.length
    ? calls.map((c, i) => ({ type: 'function_call', id: `fc_${items.length}_${i}`, call_id: `call_${items.length}_${i}`, name: c.name, arguments: JSON.stringify(c.args), status: 'completed' }))
    : [{ type: 'message', id: `msg_${items.length}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: ANSWER, annotations: [] }] }]
  const response = { id: `resp_${items.length}`, object: 'response', created_at: 1, model: j.model, status: 'completed', output, usage: { input_tokens: 120, input_tokens_details: { cached_tokens: 0 }, output_tokens: 9, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 129 } }
  if (!j.stream) return json(r, response)
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  let sequence_number = 0
  const send = d => r.write(`event: ${d.type}\ndata: ${JSON.stringify({ sequence_number: sequence_number++, ...d })}\n\n`)
  send({ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } })
  output.forEach((item, output_index) => {
    send({ type: 'response.output_item.added', output_index, item: item.type === 'message' ? { ...item, content: [] } : { ...item, arguments: '' } })
    if (item.type === 'message') send({ type: 'response.output_text.delta', output_index, content_index: 0, item_id: item.id, delta: ANSWER })
    send({ type: 'response.output_item.done', output_index, item })
  })
  send({ type: 'response.completed', response })
  r.end()
}

/** Starts it on a free port; `log` gathers what each agent's CLI offered its model and told it. */
export function pretend(target) {
  const log = []
  const server = http.createServer((q, r) => {
    let b = ''
    q.on('data', d => (b += d))
    q.on('end', () => {
      const j = b.startsWith('{') ? JSON.parse(b) : {}
      if (q.url.includes('count_tokens')) return json(r, { input_tokens: 10 })
      if (q.url.includes('/messages')) return claude(j, r)
      if (q.url.includes('/chat/completions')) return chat(j, r, target, log)
      if (q.url.includes('/responses')) return responses(j, r, target, log)
      json(r, { object: 'list', data: [{ id: 'fake', object: 'model', created: 1, owned_by: 'me' }], models: [] })
    })
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ log, slow, base: `http://127.0.0.1:${server.address().port}`, close: () => server.closeAllConnections() || server.close() })))
}
