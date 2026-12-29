/*
 * Work record hook for Claude Code and Codex (core ADR 0072): tells Skribly Tracker what a session used and
 * which checks it ran, on the issue the person works on. Reads the agent's hook payload from stdin, prints nothing and
 * always exits 0, so it can never stop the agent. Zero dependencies, one file: a copy lives in .agents/hooks/.
 *
 * Off until a person chooses it. `agent-skills hooks install --work-record --paid api|subscription` writes the choice
 * to work-record.json in the person's own config folder, by project path, so a colleague who has the same hook file from
 * the repository sends nothing. The address and the token come from the person's environment or credentials.env, as for
 * the task skill, and never from the repository. A token with a character no header can carry counts as none, since the
 * error of the request would repeat it. Inside Skribly Agent the hook is silent: the app reports itself.
 *
 * What is sent, and what is not
 * - The issue is the one task of `.skribly/tasks/` (or of `.tasks/`, where older versions wrote) whose STATE.md, or
 *   meta.json when STATE.md names no branch, has the current branch and that came from Skribly Tracker.
 *   None or several: nothing is sent and the tokens used meanwhile are never counted later.
 * - Tokens are the agent's own counts, by model. Claude Code: every message of the transcript and of its subagents once,
 *   by message id (a line written again with a higher count adds the difference). Codex: the difference of the running
 *   totals. What the transcript held before the first event of a session is the starting point and is not sent. There is
 *   no price table here, so usage of a paid API carries the amount null.
 * - A check is a Bash command that is a `test`, `lint`, `typecheck` or `build` command of `.skribly/project.json`, or a
 *   package script of such a name or `check`. Its result is sent only where it is certain: no pipe, no `;`, no `||`, not
 *   in the background, and in a failed `&&` chain only when the check was its one command. Claude Code only: Codex does
 *   not document the exit code in its hook input. Only the known part of the command is sent, with `…` for arguments,
 *   since an argument can hold a key.
 * - The name and SHA-256 of AGENTS.md, once per session. Never a prompt, an answer, output of a command or a file.
 *
 * The state of a session is kept in work-record/ of the config folder, behind a lock, since hooks run at the same time.
 * Every entry has an Idempotency-Key and waits there until the Tracker took it; one the Tracker refuses is dropped. What
 * a session that has ended could not send goes out when a later one starts in the same project. Every entry belongs to the
 * address and the token it was recorded under, kept as a salted one-way hash and never as the token: with another token,
 * a renewed one too, it stays on the computer, `hooks status` says so, and the session starts again for the new one. A
 * refusal that can pass (no access, a monthly limit, too many requests) is tried again under a new key, since the
 * Tracker answers a key it has seen with the same refusal. The end of a session is sent by a process of its own, so
 * closing the agent never waits for the network.
 */

import { spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const PAID = ['api', 'subscription']
export const KINDS = { claude: 'claude-code', codex: 'codex' }

const CHUNK = 4 * 1024 * 1024
const RECENT = 50
const WAITING_MAX = 500
const LOCK_WAIT = 10_000
const LOCK_STALE = 120_000
const REQUEST_TIMEOUT = 8_000
const KEEP_DAYS = 30
const DAY_MS = 86_400_000
const COMMAND_MAX = 2000
const LEFT_MAX = 20

const COUNTS = ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']
const LATER = new Set([401, 403, 408, 409, 425, 429])

const num = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0)
const sha = (text) => createHash('sha256').update(text).digest('hex')

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeJson(file, data) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const next = `${file}.${process.pid}.tmp`
  writeFileSync(next, `${JSON.stringify(data)}\n`, { mode: 0o600 })
  renameSync(next, file)
}

const real = (dir) => {
  try {
    return realpathSync.native(dir)
  } catch {
    return path.resolve(dir)
  }
}

export function configDir(env = process.env) {
  if (env.AGENT_SKILLS_CONFIG_DIR) return path.resolve(env.AGENT_SKILLS_CONFIG_DIR)
  const home = env.AGENT_SKILLS_HOME || os.homedir()
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'agent-skills')
}

export const choiceFile = (env) => path.join(configDir(env), 'work-record.json')
export const lastFile = (env) => path.join(configDir(env), 'work-record', 'last.json')

export function gitPlaces(cwd) {
  let dir = real(cwd)
  while (!existsSync(path.join(dir, '.git'))) {
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
  let gitDir = path.join(dir, '.git')
  if (statSync(gitDir).isFile()) {
    const named = readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/mu)
    if (!named) return null
    gitDir = path.resolve(dir, named[1].trim())
  }
  let common = gitDir
  try {
    common = path.resolve(gitDir, readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim())
  } catch {}
  let branch = ''
  try {
    branch = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').match(/^ref: refs\/heads\/(.+)$/mu)?.[1].trim() ?? ''
  } catch {}
  const main = path.basename(common) === '.git' ? real(path.dirname(common)) : dir
  return { root: dir, main, branch }
}

export function paidIn(places, env) {
  const projects = readJson(choiceFile(env))?.projects ?? {}
  const paid = (projects[places.root] ?? projects[places.main])?.paid
  return PAID.includes(paid) ? paid : null
}

function unquote(value) {
  const quote = value[0]
  if (quote === '"' || quote === "'") {
    const close = value.indexOf(quote, 1)
    if (close > 0 && !/[\r\n\u2028\u2029]/u.test(value.slice(1))) return value.slice(1, close)
  }
  for (let hash = value.indexOf('#'); hash >= 0; hash = value.indexOf('#', hash + 1)) {
    if (hash === 0) continue
    if (/\s/u.test(value[hash - 1]) && !/[\r\n\u2028\u2029]/u.test(value.slice(hash))) return value.slice(0, hash).trimEnd()
  }
  return value
}

export function credentials(env = process.env) {
  const file = env.AGENT_SKILLS_CREDENTIALS || path.join(configDir(env), 'credentials.env')
  const kept = {}
  try {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/u)) {
      const found = line.match(/^\s*(?:export\s+)?(SKR(?:IBLY|YBA)_TRACKER_(?:URL|TOKEN))\s*=\s*(.*)$/u)
      if (found) kept[found[1]] = unquote(found[2].trim())
    }
  } catch {}
  const value = (name) =>
    env[`SKRIBLY_${name}`] || env[`SKRYBA_${name}`] || kept[`SKRIBLY_${name}`] || kept[`SKRYBA_${name}`] || ''
  const address = value('TRACKER_URL')
  let end = address.length
  while (end > 0 && address[end - 1] === '/') end -= 1
  const url = address.slice(0, end)
  const token = value('TRACKER_TOKEN').trim()
  const safe = /^https:\/\//u.test(url) || /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/u.test(url)
  return safe && /^[\x20-\x7e]+$/u.test(token) ? { url, token } : null
}

export function issueOf({ root, main, branch }) {
  if (!branch) return null
  const keys = new Set()
  const places = [...new Set([root, main])].flatMap((base) => [
    path.join(base, '.skribly', 'tasks'),
    path.join(base, '.tasks')
  ])
  for (const tasks of places) {
    let names = []
    try {
      names = readdirSync(tasks)
    } catch {}
    for (const name of names) {
      const meta = readJson(path.join(tasks, name, '.fetch.json'))
      if (meta?.tracker !== 'skribly' || typeof meta.key !== 'string' || !meta.key) continue
      let state = ''
      try {
        state = readFileSync(path.join(tasks, name, 'STATE.md'), 'utf8')
      } catch {}
      const head = state.match(/^---\r?\n([\s\S]*?)\r?\n---/u)?.[1] ?? ''
      const named = head.match(/^branch:[ \t]*(.+)$/mu)?.[1].trim() || readJson(path.join(tasks, name, 'meta.json'))?.branch
      if (named === branch) keys.add(meta.key)
    }
  }
  return keys.size === 1 ? [...keys][0] : null
}

function* newLines(file, from) {
  const handle = openSync(file, 'r')
  try {
    const { size } = fstatSync(handle)
    let at = from
    let rest = Buffer.alloc(0)
    while (at < size) {
      const chunk = Buffer.alloc(Math.min(CHUNK, size - at))
      const got = readSync(handle, chunk, 0, chunk.length, at)
      if (!got) return
      at += got
      rest = Buffer.concat([rest, chunk.subarray(0, got)])
      const end = rest.lastIndexOf(10)
      if (end < 0) continue
      const lines = rest.subarray(0, end).toString('utf8').split('\n')
      rest = rest.subarray(end + 1)
      yield { lines, offset: at - rest.length }
    }
  } finally {
    closeSync(handle)
  }
}

function addTo(use, model, counts) {
  if (COUNTS.every((kind) => !counts[kind])) return
  const row = (use[model] ??= Object.fromEntries(COUNTS.map((kind) => [kind, 0])))
  for (const kind of COUNTS) row[kind] += counts[kind]
}

function claudeLine(state, line, use) {
  if (!line.includes('"usage"')) return
  let record
  try {
    record = JSON.parse(line)
  } catch {
    return
  }
  const message = record?.message
  const usage = message?.usage
  if (record?.type !== 'assistant' || !usage || !message.id || !message.model || message.model.startsWith('<')) return
  const counts = {
    input_tokens: num(usage.input_tokens),
    output_tokens: num(usage.output_tokens),
    cache_read_tokens: num(usage.cache_read_input_tokens),
    cache_write_tokens: num(usage.cache_creation_input_tokens)
  }
  const id = sha(message.id).slice(0, 12)
  const before = state.recent.find((entry) => entry.id === id)
  if (!before && state.seen.has(id)) return
  if (before) {
    addTo(use, message.model, Object.fromEntries(COUNTS.map((k) => [k, Math.max(0, counts[k] - before.counts[k])])))
    for (const kind of COUNTS) before.counts[kind] = Math.max(before.counts[kind], counts[kind])
    return
  }
  addTo(use, message.model, counts)
  state.seen.add(id)
  state.recent.push({ id, counts })
  if (state.recent.length > RECENT) state.recent.shift()
}

function codexLine(state, line, use) {
  if (!line.includes('token_count') && !line.includes('turn_context')) return
  let record
  try {
    record = JSON.parse(line)
  } catch {
    return
  }
  const payload = record?.payload
  if (record?.type === 'turn_context') {
    if (typeof payload?.model === 'string' && payload.model) state.model = payload.model
    return
  }
  const total = payload?.type === 'token_count' ? payload.info?.total_token_usage : null
  if (!total) return
  const now = {
    input: num(total.input_tokens),
    cached: num(total.cached_input_tokens),
    output: num(total.output_tokens)
  }
  const old = state.total
  const fell = !old || now.input < old.input || now.cached < old.cached || now.output < old.output
  const base = fell ? { input: 0, cached: 0, output: 0 } : old
  state.total = now
  const cached = now.cached - base.cached
  addTo(use, state.model || 'unknown', {
    input_tokens: Math.max(0, now.input - base.input - cached),
    output_tokens: now.output - base.output,
    cache_read_tokens: cached,
    cache_write_tokens: 0
  })
}

function subagentFiles(transcript) {
  const dir = path.join(transcript.replace(/\.jsonl$/u, ''), 'subagents')
  try {
    return readdirSync(dir, { recursive: true })
      .filter((name) => String(name).endsWith('.jsonl'))
      .map((name) => path.join(dir, String(name)))
      .toSorted()
  } catch {
    return []
  }
}

export function usedSince(state, agent, transcript) {
  const use = {}
  if (typeof transcript !== 'string' || !transcript.endsWith('.jsonl')) return use
  const files = agent === 'claude' ? [transcript, ...subagentFiles(transcript)] : [transcript]
  for (const file of files) {
    let size
    try {
      size = statSync(file).size
    } catch {
      continue
    }
    const from = state.files[file] ?? 0
    if (size < from) state.files[file] = size
    if (size <= from) continue
    for (const { lines, offset } of newLines(file, from)) {
      for (const line of lines) (agent === 'claude' ? claudeLine : codexLine)(state, line, use)
      state.files[file] = offset
    }
  }
  return use
}

const words = (command) => command.trim().replace(/\s+/gu, ' ')
const PACKAGE_SCRIPT =
  /^(?:npm|pnpm|yarn|bun)(?: run)?(?: -s| --silent)? (?:check|test|lint|typecheck|type-check|build)(?::[\w:.-]+)?(?: |$)/u

function checkIn(command, root) {
  const commands = readJson(path.join(root, '.skribly', 'project.json'))?.commands ?? {}
  const known = ['test', 'lint', 'typecheck', 'build']
    .map((name) => (typeof commands[name] === 'string' ? words(commands[name]) : ''))
    .find((name) => name && (command === name || command.startsWith(`${name} `)))
  const name = known || command.match(PACKAGE_SCRIPT)?.[0].trim()
  if (!name) return null
  const more = command.slice(name.length).replace(/ \d?>&\d/gu, '')
  return `${name.slice(0, COMMAND_MAX)}${more.trim() ? ' …' : ''}`
}

export function checksOf(payload, root) {
  const command = payload.tool_input?.command
  if (payload.tool_name !== 'Bash' || typeof command !== 'string' || payload.tool_input.run_in_background) return []
  const failed = payload.hook_event_name === 'PostToolUseFailure'
  const error = String(payload.error ?? '')
  if (failed && (payload.is_interrupt || !/^Exit code \d+/u.test(error) || /\bcd: /u.test(error))) return []
  if (!failed && (payload.tool_response?.interrupted || payload.tool_response?.backgroundTaskId)) return []
  const quoted = /'[^']*'|"(?:[^"\\]|\\.)*"/gu
  const bare = command.replace(quoted, '').replaceAll('&&', '')
  if ((command.match(quoted) ?? []).some((part) => part.includes('&&'))) return []
  if (/[;|&\n`]|\$\(|<<|^\s*[!({]/u.test(bare.trim().replace(/\d?>&\d/gu, ''))) return []
  const steps = command
    .split('&&')
    .map((step) => words(step).replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*) )+/u, ''))
    .filter((step) => !/^cd(?: |$)/u.test(step))
  if (failed && steps.length !== 1) return []
  return steps
    .map((step) => checkIn(step, root))
    .filter(Boolean)
    .map((name) => ({ command: name, passed: !failed }))
}

function sealOf({ url, token }, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: createHmac('sha256', salt).update(`${url}\0${token}`).digest('hex') }
}

const fits = (seal, to) => Boolean(seal?.salt) && sealOf(to, seal.salt).hash === seal.hash

function newRun({ root, main, issue, seal }, at) {
  const entries = []
  try {
    const sha256 = sha(readFileSync(path.join(root, 'AGENTS.md')))
    entries.push({ kind: 'rules', body: { name: 'AGENTS.md', version: sha256.slice(0, 12), sha256, at } })
  } catch {}
  const place = { root, main }
  return { id: randomUUID(), place, seal, issue, session: null, count: 0, tries: 0, entries, ended: false }
}

function record(state, on, kind, body) {
  let run = state.runs.at(-1)
  if (!run || run.ended) {
    run = newRun({ ...on, seal: state.seal }, body.at)
    state.runs.push(run)
  }
  run.entries.push({ kind, body })
  if (run.entries.length > WAITING_MAX) run.entries.shift()
}

async function post({ url, token, fetchImpl }, run, route, body, step) {
  const response = await fetchImpl(`${url}/api/v1${route}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'agent-skills',
      'idempotency-key': `"${run.id}:${step}:${run.tries}"`
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT)
  })
  if (response.ok) return { answer: await response.json().catch(() => null) }
  if (LATER.has(response.status)) run.tries += 1
  if (response.status >= 500 || LATER.has(response.status)) throw new Error(`HTTP ${response.status}`)
  return { refused: response.status }
}

async function deliverRun(run, agent, to, save) {
  if (!run.session && run.entries.length) {
    const { answer, refused } = await post(
      to,
      run,
      `/issues/${encodeURIComponent(run.issue)}/agent-sessions`,
      { agent: KINDS[agent] },
      'start'
    )
    const id = answer?.data?.id
    if (!id) return refused ?? 'no session'
    run.session = String(id)
    save()
  }
  const route = `/agent-sessions/${encodeURIComponent(run.session ?? '')}`
  let lost = null
  while (run.entries.length) {
    const { kind, body } = run.entries[0]
    const { refused } = await post(to, run, `${route}/${kind}`, body, run.count + 1)
    lost ??= refused ?? null
    run.entries.shift()
    run.count += 1
    save()
  }
  if (run.ended && run.session) await post(to, run, `${route}/finish`, { outcome: 'completed' }, 'end')
  return lost
}

async function deliver(state, agent, to, save, mine) {
  let lost = null
  for (const run of state.runs.filter(mine)) {
    const refused = await deliverRun(run, agent, to, save)
    lost ??= refused
    if (!run.ended && run.session) continue
    state.runs = state.runs.filter((one) => one !== run)
    save()
  }
  return lost
}

async function send(state, agent, to, save, mine) {
  try {
    const refused = await deliver(state, agent, to, save, mine)
    return refused ? `refused: ${refused}` : null
  } catch (error) {
    save()
    return String(error?.cause?.code || error?.message || error).slice(0, 200)
  }
}

async function locked(file, work, wait = LOCK_WAIT) {
  const lock = `${file}.lock`
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const until = Date.now() + wait
  for (;;) {
    try {
      mkdirSync(lock)
      break
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE) rmSync(lock, { recursive: true, force: true })
      } catch {}
      if (Date.now() >= until) return
      await new Promise((resolve) => {
        setTimeout(resolve, 50)
      })
    }
  }
  try {
    await work()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

function forgetOld(dir, now) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name)
    if (name !== 'last.json' && now - statSync(file).mtimeMs > KEEP_DAYS * DAY_MS) rmSync(file, { recursive: true })
  }
}

function openState(file) {
  const kept = readJson(file)
  const sender = { agent: '', seal: null }
  const fresh = { ...sender, issue: null, files: {}, seen: [], recent: [], total: null, model: '', runs: [] }
  const state = { ...fresh, ...kept }
  state.seen = new Set(state.seen)
  return { state, isNew: !kept }
}

function stateFiles(dir) {
  try {
    return readdirSync(dir)
      .filter((name) => /^[0-9a-f]{32}\.json$/u.test(name))
      .map((name) => path.join(dir, name))
  } catch {
    return []
  }
}

const isUnsent = (run) => run.entries.length > 0 || Boolean(run.ended && run.session)

export const waitingForOther = (env, to) =>
  stateFiles(path.join(configDir(env), 'work-record'))
    .flatMap((file) => readJson(file)?.runs ?? [])
    .filter((run) => isUnsent(run) && !fits(run.seal, to)).length

async function deliverLeft(dir, own, to, { env, at, main }) {
  const mine = (run) => run.ended && run.place?.main === main && fits(run.seal, to)
  const isLeft = (state) => Boolean(KINDS[state?.agent] && state.runs?.some(mine))
  const files = stateFiles(dir).filter((file) => file !== own && isLeft(readJson(file)))
  let problem = null
  for (const file of files.slice(0, LEFT_MAX)) {
    if (problem) return
    await locked(
      file,
      async () => {
        const { state } = openState(file)
        if (!isLeft(state)) return
        const save = () => writeJson(file, { ...state, seen: [...state.seen] })
        problem = await send(state, state.agent, to, save, mine)
        writeJson(lastFile(env), { at, problem })
      },
      0
    )
  }
}

function endRun(state) {
  const run = state.runs.at(-1)
  if (run) run.ended = true
}

function collect(state, { payload, agent, places, paid, to, checks, isNew, at }) {
  const event = payload.hook_event_name
  const issue = issueOf(places)
  const { root, main } = places
  const isOther = !fits(state.seal, to)
  const moved = isOther || issue !== state.issue || event === 'SessionStart'
  if (isNew || moved || !event.startsWith('PostToolUse')) {
    const use = usedSince(state, agent, payload.transcript_path)
    const counted = !isOther && event !== 'SessionStart' && state.issue ? Object.entries(use) : []
    for (const [model, tokens] of counted)
      record(state, { root, main, issue: state.issue }, 'usage', {
        source: paid,
        model: model.slice(0, 200),
        ...tokens,
        amount: null,
        at
      })
  }
  if (moved) endRun(state)
  if (isOther) state.seal = sealOf(to)
  state.issue = issue
  if (issue) for (const check of checks) record(state, { root, main, issue }, 'checks', { ...check, at })
  if (event === 'SessionEnd') endRun(state)
}

export async function report(payload, agent, { env = process.env, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (!KINDS[agent] || !payload || typeof payload !== 'object' || env.SKRIBLY_TERMINAL) return
  if (typeof payload.session_id !== 'string' || typeof payload.hook_event_name !== 'string') return
  const places = gitPlaces(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd())
  const paid = places && paidIn(places, env)
  const to = paid && credentials(env)
  if (!to) return
  const tool = payload.hook_event_name.startsWith('PostToolUse')
  const checks = tool && agent === 'claude' ? checksOf(payload, places.root) : []
  if (tool && !checks.length) return
  const dir = path.join(configDir(env), 'work-record')
  const file = path.join(dir, `${sha(`${agent}\0${payload.session_id}`).slice(0, 32)}.json`)
  await locked(file, async () => {
    const at = new Date(now()).toISOString()
    const { state, isNew } = openState(file)
    const save = () => writeJson(file, { ...state, seen: [...state.seen] })
    state.agent = agent
    collect(state, { payload, agent, places, paid, to, checks, isNew, at })
    save()
    if (isNew) forgetOld(dir, now())
    const mine = (run) => fits(run.seal, to) && paidIn(run.place, env) !== null
    if (!state.runs.some(mine)) return
    writeJson(lastFile(env), { at, problem: await send(state, agent, { ...to, fetchImpl }, save, mine) })
  })
  if (payload.hook_event_name !== 'SessionStart') return
  const at = new Date(now()).toISOString()
  await deliverLeft(dir, file, { ...to, fetchImpl }, { env, at, main: places.main })
}

const invoked = (() => {
  try {
    return process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

function inOwnProcess(input, agent) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--agent', agent, '--own-process'], {
    cwd: os.homedir(),
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true
  })
  child.stdin.end(input)
  child.unref()
}

if (invoked) {
  try {
    const at = process.argv.indexOf('--agent')
    const agent = at > 0 ? process.argv[at + 1] : ''
    const input = readFileSync(0, 'utf8')
    const payload = JSON.parse(input)
    if (payload.hook_event_name === 'SessionEnd' && !process.argv.includes('--own-process')) inOwnProcess(input, agent)
    else await report(payload, agent)
  } catch {}
}
