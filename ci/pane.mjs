// Drives Council's pane in the real terminal app (inside tmux), against pretend models, and prints the screens.
//   node ci/pane.mjs <home> <guest>
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ANSWER, pretend } from './models.mjs'
import { settings } from './settings.mjs'

const [homeArg, guest = 'qwen'] = process.argv.slice(2)
const home = path.resolve(homeArg)
const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'council-pane-'))
fs.writeFileSync(path.join(work, 'note.txt'), 'The code word is heron.\n')
const model = await pretend(work)
const env = settings(home, model.base)
// What a person has already answered on their first start: the theme, the folder, the key.
fs.mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
fs.writeFileSync(path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, customApiKeyResponses: { approved: ['pretend'], rejected: [] }, projects: { [work]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }))

const tmux = (...a) => execFileSync('tmux', ['-L', 'council', ...a], { encoding: 'utf8', env: { ...env, TERM: 'xterm-256color' } })
const screen = () => tmux('capture-pane', '-p', '-t', 'c').replace(/\s+$/, '')
const wait = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
async function until(name, test, s = 40) {
  let seen = ''
  for (let i = 0; i < s * 4; i++) { seen = screen(); if (test(seen)) break; await wait(250) }
  const ok = test(seen)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n${seen.split('\n').map(l => `     | ${l}`).join('\n')}`)
  return ok
}
const type = async text => { tmux('send-keys', '-t', 'c', '-l', text); await wait(600) }
const key = async (...k) => { tmux('send-keys', '-t', 'c', ...k); await wait(600) }
/** Its processes, whatever they call themselves; tmux and Claude Code hold no such word. */
const running = () => spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'args='], { encoding: 'utf8' }).stdout.split('\n').filter(l => l.toLowerCase().includes(guest) && !l.includes('pane.mjs')).map(l => l.trim().slice(0, 90))

try {
  tmux('new-session', '-d', '-s', 'c', '-x', '132', '-y', '42', '-c', work, process.env.CLAUDE_BIN ?? 'claude')
  await until('Claude Code starts', s => /❯|>\s/.test(s) && !/trust|Loading/i.test(s))
  await wait(1500)
  await type('/council')
  await key('Enter')
  await until('the picker lists the agents found here', s => /Who's in\?/.test(s) && /Qwen/.test(s))
  await key('Escape')
  await wait(500)
  await type(`/council ${guest}`)
  await key('Enter')
  await until('the lane opens', s => /Ask Qwen|To /.test(s))
  // The pane opened on the person's own command, so it has the keyboard already.
  await type('What is the code word?')
  await key('Enter')
  await type('SLOW answer')
  await until('the answer shows', s => s.includes(ANSWER))
  await wait(500)
  await type(' please')
  await until('what is typed while an answer lands stays in the field', s => /›: SLOW answer please/.test(s), 3)
  await key('Enter')
  await until('a long answer is under way', s => /Thinking|Working|0:0[1-9]/.test(s))
  await wait(2500)
  const during = running()
  await type('/stop')
  await key('Enter')
  await until('Stop shows as stopped', s => /stopped/i.test(s), 15)
  await wait(1000)
  const after = running()
  const isEnded = during.length > 0 && after.length === 0 && model.slow.opened > 0 && model.slow.opened === model.slow.closed
  if (!isEnded) failed++
  console.log(`${isEnded ? 'ok  ' : 'FAIL'} Stop ended its program  ${during.length} processes while answering, ${after.length} after; the model saw ${model.slow.closed} of ${model.slow.opened} calls cut off\n     | ${[...during, '--', ...after].join('\n     | ')}`)
} finally {
  spawnSync('tmux', ['-L', 'council', 'kill-server'])
  model.close()
}
console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
