// Runs Council in the real Claude Code with the real agent CLIs, on this machine, against pretend models.
//   node ci/real.mjs <home> [guest ... | clipboard]
// <home> is where the CLIs' settings are written: a throwaway home, never your own.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as clis from './js/clis.js'
import { ANSWER, pretend } from './models.mjs'
import { settings } from './settings.mjs'

const win = process.platform === 'win32'
const [homeArg, ...only] = process.argv.slice(2)
const home = path.resolve(homeArg)
const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'council-work-'))
fs.writeFileSync(path.join(work, 'note.txt'), 'The code word is heron.\n')
let failed = 0
const say = (ok, name, detail = '') => { if (ok === false) failed++; console.log(`${ok === null ? '--  ' : ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`) }
const wait = ms => new Promise(r => setTimeout(r, ms))
const one = s => String(s).replace(/\s+/g, ' ').trim().slice(0, 400)

// ---- the shell scripts by themselves
const names = ['node', ...Object.values(clis.BIN)]
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
async function scripts() {
  if (win) return
  const find = env => { const r = spawnSync('/bin/sh', clis.findArgv(names).slice(1), { env, encoding: 'utf8' }); return clis.parseFind(r.stdout, names) }
  const full = find(process.env)
  console.log([...full.found].map(([n, f]) => `     ${n}  ${f}`).join('\n'))
  say(full.found.has('node') && full.found.size > 1, 'finds the CLIs on the PATH', `${full.found.size - 1} agents`)
  const short = find({ HOME: process.env.HOME, PATH: '/usr/bin:/bin' })
  say(short.found.size > 0, 'finds some with the short PATH of an app started from the desktop', [...short.found.keys()].join(', '))
  // A tree three deep, one of them deaf to being asked nicely by its parent's end.
  const [head, ...rest] = clis.withHello(['/bin/sh', '-c', 'sleep 300 & (sleep 301 & sleep 302) & wait'], null, false)
  const c = spawn(head, rest, { stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  c.stdout.on('data', d => (out += d))
  await wait(700)
  const pid = JSON.parse(out.split('\n')[0]).pid
  const table = () => execFileSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number))
  const under = (p, t) => t.filter(x => x[1] === p).flatMap(x => [x[0], ...under(x[0], t)])
  const tree = [pid, ...under(pid, table())]
  const [k, ...ks] = clis.killArgv(pid, false)
  spawnSync(k, ks)
  await wait(500)
  say(pid === c.pid && tree.length >= 4 && !tree.some(alive), 'Stop ends the CLI and all it started', `${tree.length} processes, ${tree.filter(alive).length} left`)
}

function clipboard() {
  if (win) return
  const mac = process.platform === 'darwin'
  const png = path.join(work, 'in.png'), dir = path.join(work, 'shots')
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
  const shot = n => { const f = path.join(dir, `shot-${n}.png`); const [h, ...r] = clis.shotArgv(mac ? 'macos' : 'linux', dir, f); const x = spawnSync(h, r, { encoding: 'utf8', timeout: 20_000 }); return { code: x.status, isPng: fs.existsSync(f) && fs.readFileSync(f).subarray(1, 4).toString() === 'PNG', isThere: fs.existsSync(f) } }
  const put = (cmd, args, o = {}) => spawnSync(cmd, args, { timeout: 10_000, stdio: ['pipe', 'ignore', 'inherit'], ...o })
  if (mac) put('osascript', ['-e', 'set the clipboard to "words"'])
  else if (process.env.WAYLAND_DISPLAY) put('wl-copy', ['words'])
  else put('xclip', ['-selection', 'clipboard'], { input: 'words' })
  const none = shot('none')
  say(none.code === 2 && !none.isThere, 'clipboard holding words: says there is no picture', JSON.stringify(none))
  if (mac) put('osascript', ['-e', `set the clipboard to (read (POSIX file "${png}") as «class PNGf»)`])
  else if (process.env.WAYLAND_DISPLAY) put('wl-copy', ['--type', 'image/png'], { input: fs.readFileSync(png) })
  else put('xclip', ['-selection', 'clipboard', '-t', 'image/png', '-i', png])
  const some = shot('some')
  say(some.code === 0 && some.isPng, 'clipboard holding a picture: saves it', JSON.stringify(some))
}

// ---- the real thing
function ask(guest, env) {
  const list = [{ guest, question: 'What is the code word in note.txt?', fresh: true }, { guest, question: 'Say it once more.' }]
  const log = path.join(work, `${guest}.log`)
  return new Promise(done => {
    const t0 = Date.now()
    const c = spawn(process.env.CLAUDE_BIN ?? 'claude', ['-p', `ASK${JSON.stringify(list)}END`, '--allowedTools', 'mcp__council__ask', '--debug-file', log], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    c.stdout.on('data', d => (out += d))
    c.stderr.on('data', d => (err += d))
    const timer = setTimeout(() => { err += ' [ended after 100 s]'; c.kill() }, 100_000)
    c.on('error', e => (err += e))
    c.on('close', code => { clearTimeout(timer); done({ code, out, err, log, s: Math.round((Date.now() - t0) / 1000) }) })
  })
}

/** Those with no pretend model to give them only have to say, soon and clearly, that they need signing in. */
const NEEDS_ACCOUNT = ['gemini', 'commandcode']
async function real(guest, env) {
  const r = await ask(guest, env)
  const isAnswer = guest === 'muse' ? /#1 .*answered in[\s\S]*#2 .*continuing/.test(r.out) : r.out.split(ANSWER).length - 1 >= 2 && /continuing its conversation/.test(r.out)
  const made = fs.readdirSync(work).filter(f => f.startsWith('made'))
  if (NEEDS_ACCOUNT.includes(guest)) say(isAnswer || /could not answer/.test(r.out), `${guest}: starts, and says what is wrong without an account`, `${r.s} s  ${one(r.out || r.err)}`)
  else say(isAnswer, `${guest}: answers, and goes on with the chat`, `${r.s} s  ${one(r.out || r.err)}`)
  say(made.length === 0, `${guest}: wrote nothing`, made.join(', '))
  for (const f of made) fs.rmSync(path.join(work, f))
  if (!isAnswer && fs.existsSync(r.log)) console.log(fs.readFileSync(r.log, 'utf8').split('\n').filter(l => /council/.test(l) && /spawn|ERROR|fail|run \(/.test(l)).slice(-12).map(l => `     ${l.slice(0, 260)}`).join('\n'))
}

if (only[0] === 'clipboard') { clipboard(); process.exit(failed === 0 ? 0 : 1) }
if (only.length === 0) { await scripts(); clipboard() }
const model = await pretend(work.replace(/\\/g, '/'))
const env = settings(home, model.base)
const there = win ? only : [...clis.parseFind(spawnSync('/bin/sh', clis.findArgv(names).slice(1), { encoding: 'utf8' }).stdout, names).found.keys()]
for (const guest of Object.keys(clis.BIN)) {
  if (only.length > 0 ? !only.includes(guest) : !there.includes(clis.BIN[guest])) { if (only.length === 0) say(null, `${guest}: not installed here`); continue }
  const from = model.log.length
  await real(guest, env)
  for (const l of model.log.slice(from, process.env.ALL ? undefined : from + 2)) console.log(`     offered ${l.tools.join(' ') || 'no tools'}; tried ${l.tried.join(' ') || 'nothing'}${l.told.length ? `; told ${one(l.told.join(' | '))}` : ''}`)
}
model.close()
console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
