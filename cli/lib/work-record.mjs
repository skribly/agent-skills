/*
 * Installs, removes and reports the work record hook of a project (`agent-skills hooks install --work-record`, CR-M0-7).
 * The hook (shared/scripts/work-record.mjs) is copied to .agents/hooks/work-record.mjs and wired for the events it
 * needs: Claude Code in .claude/settings.json (session start and end, the end of a turn, a shell command that ended),
 * Codex in .codex/hooks.json (session start and end, the end of a turn). The entries run in the background, the end of a
 * session hands over to a process of its own, and no entry can stop the agent.
 * The files belong to the repository, the choice to the person: `--paid api|subscription` writes this project into
 * work-record.json of the person's config folder and `--paid off` takes it out, so the hook of a colleague who chose
 * nothing sends nothing. Installing and the status name the issue the current branch reports to, or say that none does,
 * since a branch without a task of its own sends nothing. Entries are recognised by the file name of the hook; the person's own hooks stay.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import {
  choiceFile,
  configDir,
  credentials,
  gitPlaces,
  issueOf,
  lastFile,
  PAID,
  paidIn,
  waitingForOther
} from '../../shared/scripts/work-record.mjs'
import { codexHook } from './codex-hook.mjs'
import { insideProject, objectAt, readJsonObject, writeJsonObject } from './json-file.mjs'
import { REPO } from './paths.mjs'
import { text } from './lang.mjs'

const MARK = 'hooks/work-record.mjs'
const HOOK = '.agents/hooks/work-record.mjs'
const SOURCE = path.join(REPO, 'shared', 'scripts', 'work-record.mjs')
const TIMEOUT = 120
const END_TIMEOUT = 3

const entry = (run, { matcher, end = false } = {}) => ({
  ...(matcher ? { matcher } : {}),
  hooks: [{ type: 'command', ...run, ...(end ? { timeout: END_TIMEOUT } : { async: true, timeout: TIMEOUT }) }]
})

const CLAUDE = { command: `node "\${CLAUDE_PROJECT_DIR:-.}/${HOOK}" --agent claude` }
const CODEX = codexHook(HOOK, { guard: false })

export const WORK_RECORD_WIRING = {
  claude: {
    file: '.claude/settings.json',
    events: {
      SessionStart: entry(CLAUDE),
      PostToolUse: entry(CLAUDE, { matcher: 'Bash' }),
      PostToolUseFailure: entry(CLAUDE, { matcher: 'Bash' }),
      Stop: entry(CLAUDE),
      SessionEnd: entry(CLAUDE, { end: true })
    }
  },
  codex: {
    file: '.codex/hooks.json',
    events: { SessionStart: entry(CODEX), Stop: entry(CODEX), SessionEnd: entry(CODEX, { end: true }) }
  }
}
export const WORK_RECORD_AGENTS = Object.keys(WORK_RECORD_WIRING)
export const WORK_RECORD_PAID = [...PAID, 'off']

const ours = (item) => JSON.stringify(item ?? null).includes(MARK)
const listAt = (hooks, event) => (Array.isArray(hooks?.[event]) ? hooks[event] : [])

export function workRecordAgents(value) {
  if (!value || value === 'all') return WORK_RECORD_AGENTS
  const list = String(value)
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
  const bad = list.filter((name) => !WORK_RECORD_AGENTS.includes(name))
  if (bad.length)
    throw new Error(`no hook support known for: ${bad.join(', ')} (known: ${WORK_RECORD_AGENTS.join(', ')})`)
  return list
}

function wire(project, agent, dryRun) {
  const { file: name, events } = WORK_RECORD_WIRING[agent]
  const file = insideProject(project, name)
  const data = readJsonObject(file)
  const before = JSON.stringify(data)
  const hooks = objectAt(data, 'hooks')
  for (const [event, wanted] of Object.entries(events)) {
    const list = listAt(hooks, event)
    const at = list.findIndex(ours)
    hooks[event] = at < 0 ? [...list, structuredClone(wanted)] : list.with(at, structuredClone(wanted))
  }
  const changed = before !== JSON.stringify(data)
  if (changed && !dryRun) writeJsonObject(file, data)
  return changed
}

function unwire(project, agent, dryRun) {
  const file = insideProject(project, WORK_RECORD_WIRING[agent].file)
  if (!existsSync(file)) return false
  const data = readJsonObject(file)
  let found = false
  for (const event of Object.keys(data.hooks ?? {})) {
    const list = listAt(data.hooks, event)
    if (!list.some(ours)) continue
    found = true
    const kept = list.filter((item) => !ours(item))
    if (kept.length) data.hooks[event] = kept
    else delete data.hooks[event]
  }
  if (!found) return false
  if (!Object.keys(data.hooks).length) delete data.hooks
  if (dryRun) return true
  if (Object.keys(data).length) writeJsonObject(file, data)
  else rmSync(file)
  return true
}

function choose(places, paid, env, dryRun) {
  const file = choiceFile(env)
  const data = readJsonObject(file)
  const projects = objectAt(data, 'projects')
  const had = [places.root, places.main].some((root) => projects[root])
  if (paid === 'off') {
    delete projects[places.root]
    delete projects[places.main]
  } else projects[places.main] = { paid }
  if (!dryRun && (had || paid !== 'off')) {
    mkdirSync(configDir(env), { recursive: true, mode: 0o700 })
    writeJsonObject(file, data)
  }
  return had
}

function issueLine(places, say) {
  const issue = issueOf(places)
  const branch = places.branch || 'HEAD'
  return `  ${say(issue ? 'workRecord.issue' : 'workRecord.noIssue', { issue, branch })}`
}

function placesOf(project, say) {
  const places = gitPlaces(project)
  if (!places) throw new Error(say('workRecord.noGit', { dir: project }))
  return places
}

export function installWorkRecord(
  project,
  { agents = WORK_RECORD_AGENTS, paid, dryRun = false, env = process.env, say = text('en') } = {}
) {
  if (!WORK_RECORD_PAID.includes(paid)) throw new Error(say('workRecord.needsPaid'))
  const places = placesOf(project, say)
  if (paid === 'off') {
    const had = choose(places, paid, env, dryRun)
    return { lines: [say(had ? 'workRecord.offForYou' : 'workRecord.wasOff')] }
  }
  const lines = []
  const file = insideProject(project, HOOK)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== readFileSync(SOURCE, 'utf8')) {
    if (!dryRun) {
      mkdirSync(path.dirname(file), { recursive: true })
      copyFileSync(SOURCE, file)
    }
    lines.push(say(dryRun ? 'guard.wouldCopy' : 'guard.copied', { file: HOOK }))
  }
  for (const agent of agents) {
    const changed = wire(project, agent, dryRun)
    const key = changed ? (dryRun ? 'guard.wouldWire' : 'guard.wired') : 'guard.alreadyWired'
    const { file: name, events } = WORK_RECORD_WIRING[agent]
    lines.push(`${say(key)} ${agent}: ${name} (${Object.keys(events).join(', ')})`)
  }
  choose(places, paid, env, dryRun)
  lines.push(say(dryRun ? 'workRecord.wouldBeOn' : 'workRecord.onForYou', { paid: say(`workRecord.paid.${paid}`) }))
  lines.push(say('workRecord.sends'))
  if (agents.includes('codex')) lines.push(`  ${say('guard.note', { hint: say('workRecord.codexNote') })}`)
  if (!credentials(env)) lines.push(`  ${say('guard.note', { hint: say('workRecord.noTracker') })}`)
  lines.push(issueLine(places, say))
  lines.push(say('guard.commit', { dir: '.agents/hooks/' }))
  return { lines }
}

export function uninstallWorkRecord(
  project,
  { agents = WORK_RECORD_AGENTS, dryRun = false, env = process.env, say = text('en') } = {}
) {
  const lines = []
  for (const agent of agents)
    if (unwire(project, agent, dryRun))
      lines.push(say(dryRun ? 'guard.wouldUnwire' : 'guard.unwired', { agent, file: WORK_RECORD_WIRING[agent].file }))
  const file = insideProject(project, HOOK)
  const stillWired = wiredFor(project).some((agent) => !agents.includes(agent))
  if (!stillWired && existsSync(file)) {
    if (!dryRun) rmSync(file)
    lines.push(say(dryRun ? 'guard.wouldRemove' : 'guard.removed', { file: HOOK }))
  }
  const places = stillWired ? null : gitPlaces(project)
  if (places && choose(places, 'off', env, dryRun)) lines.push(say('workRecord.forgotten'))
  if (!lines.length) lines.push(say('workRecord.none'))
  return { lines }
}

function wiredFor(project) {
  return WORK_RECORD_AGENTS.filter((agent) => {
    const { file, events } = WORK_RECORD_WIRING[agent]
    try {
      const { hooks } = readJsonObject(insideProject(project, file))
      return Object.keys(events).every((event) => listAt(hooks, event).some(ours))
    } catch {
      return false
    }
  })
}

function copyState(project) {
  const file = path.join(path.resolve(project), HOOK)
  if (!existsSync(file)) return 'missing'
  return readFileSync(file, 'utf8') === readFileSync(SOURCE, 'utf8') ? 'current' : 'outdated'
}

function lastSent(env) {
  try {
    return readJsonObject(lastFile(env))
  } catch {
    return {}
  }
}

export function workRecordStatus(project, { env = process.env, say = text('en') } = {}) {
  const places = gitPlaces(project)
  const paid = (places && paidIn(places, env)) ?? 'off'
  const wired = wiredFor(project)
  const copy = copyState(project)
  const { at = null, problem = null } = paid === 'off' ? {} : lastSent(env)
  const lines = [
    say('workRecord.status', {
      file: HOOK,
      copy: say(`workRecord.copy.${copy}`),
      agents: wired.length ? wired.join(', ') : say('guard.noAgent'),
      paid: say(`workRecord.paid.${paid}`)
    })
  ]
  const to = paid === 'off' ? null : credentials(env)
  const count = to ? waitingForOther(env, to) : 0
  if (paid !== 'off' && !to) lines.push(`  ${say('workRecord.noTracker')}`)
  if (paid !== 'off') lines.push(issueLine(places, say))
  if (at) lines.push(`  ${say(problem ? 'workRecord.lastProblem' : 'workRecord.lastSent', { at, problem })}`)
  if (count) lines.push(`  ${say('workRecord.otherToken', { count })}`)
  return { file: HOOK, copy, wired, paid, last: at ? { at, problem } : null, lines }
}
