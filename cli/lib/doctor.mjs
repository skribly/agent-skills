/*
 * This module builds an environment report for agent installations, tools, trackers, hooks, and settings.
 * The command line interface uses the report to diagnose configuration and installation health.
 * Environment report: agent CLIs and config dirs, recorded installs and their health, trackers, hook, attribution,
 * and the project's skills-lock.json (a locked skill whose copy changed or is gone is a problem).
 * Every problem is an { problem, fix } pair in report.issues, written in plain words with the command that fixes it;
 * report.problems keeps the same text as one string each for older readers of the JSON.
 * A project whose CLAUDE.md is more than the one-line pointer @AGENTS.md while an AGENTS.md exists gets a warning:
 * Claude Code reads only CLAUDE.md, so AGENTS.md is hidden from it or the extra lines from every other agent (report.claudeMd).
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { loadCredentials, permissionWarning } from '../../skills/task/scripts/lib/credentials.mjs'
import { REGISTRY } from '../../skills/task/scripts/tasks.mjs'
import { AGENT_IDS, AGENTS, ALIASES, skillVisibility, TARGETS } from './adapters.mjs'
import { LOCK_FILE, lockStatus } from './skills-lock.mjs'
import { agentFilesStatus } from './agent-files.mjs'
import { guardStatus, guardWarnings, portableGuardStatus, testGuardStatus } from './agent-guard.mjs'
import { attributionStatus } from './attribution.mjs'
import { hookStatus } from './hooks.mjs'
import { readRecord } from './installer.mjs'
import { display, homeDir, recordFile, REPO } from './paths.mjs'
import { text } from './lang.mjs'

export function which(bin, env = process.env) {
  const exts =
    process.platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').map((e) => e.toLowerCase()) : ['']
  for (const dir of String(env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)) {
    for (const ext of exts) {
      const full = path.join(dir, bin + ext)
      try {
        if (statSync(full).isFile()) return full
      } catch {}
    }
  }
  return null
}

const exists = (p) => {
  try {
    lstatSync(p)
    return true
  } catch {
    return false
  }
}

export const CLAUDE_POINTER = '@AGENTS.md'

export function claudeMdStatus(project) {
  const agents = path.join(project, 'AGENTS.md')
  const claude = path.join(project, 'CLAUDE.md')
  if (!existsSync(agents) || !existsSync(claude)) return { state: 'none' }
  let body
  try {
    body = readFileSync(claude, 'utf8')
  } catch {
    return { state: 'unreadable' }
  }
  return { state: body.replace(/^\uFEFF/, '').trim() === CLAUDE_POINTER ? 'pointer' : 'hides' }
}

export function doctor({ project, env = process.env, say = text('en') } = {}) {
  const home = homeDir(env)
  const show = (p) => display(p, { home })
  const report = {
    node: process.version,
    repo: REPO,
    agents: [],
    installs: [],
    problems: [],
    issues: [],
    notes: [],
    warnings: [],
    visibility: {},
    trackers: [],
    hook: null,
    attribution: null
  }

  const problem = (key, values, fixKey = key) => {
    const found = say(`doctor.issue.${key}`, values)
    const fix = say(`doctor.fix.${fixKey}`, values)
    report.issues.push({ problem: found, fix })
    report.problems.push(`${found}. ${say('doctor.fixLabel')}: ${fix}`)
  }
  const few = (names) => `${names.slice(0, 5).join(', ')}${names.length > 5 ? ', ...' : ''}`
  const [major] = process.versions.node.split('.').map(Number)
  if (major < 20) problem('node', { version: process.version })

  const record = readRecord(env)
  for (const id of AGENT_IDS) {
    const agent = AGENTS[id]
    const bin = agent.bins.map((b) => which(b, env)).find(Boolean) || null
    const dirs = agent.dirs(env).filter((d) => existsSync(d))
    const userInstalls = record.entries.filter((e) => e.scope === 'user' && e.targets.includes(id)).length
    report.agents.push({ id, label: agent.label, bin, config: dirs.map(show), userInstalls, invoke: agent.invoke })
  }

  const byRoot = new Map()
  const missing = new Map()
  for (const e of record.entries) {
    const key = `${e.scope}|${e.root}`
    const g = byRoot.get(key) || { scope: e.scope, root: e.root, entries: 0, skills: new Set(), targets: new Set() }
    g.entries++
    g.skills.add(e.skill)
    e.targets.forEach((t) => g.targets.add(t))
    byRoot.set(key, g)
    if (!exists(e.path)) {
      const key = `${e.scope}|${e.root}`
      missing.set(key, [...(missing.get(key) || []), e])
    } else if (e.mode === 'link') {
      try {
        realpathSync(e.path)
      } catch {
        problem('brokenLink', { path: show(e.path) })
      }
    }
  }
  for (const entries of missing.values()) {
    const { scope, root } = entries[0]
    const names = [...new Set(entries.map((e) => e.skill))]
    const targets = [...new Set(entries.flatMap((e) => e.targets))].sort()
    const where = scope === 'project' ? ` --project "${root}"` : ''
    if (scope === 'project' && !existsSync(root))
      problem('projectGone', { root: show(root), count: names.length, where })
    else
      problem('foldersGone', {
        count: names.length,
        place: scope === 'project' ? show(root) : say('doctor.homeFolder'),
        list: few(names),
        agents: targets.join(', '),
        targets: targets.join(','),
        where,
        names: names.join(',')
      })
  }
  report.installs = [...byRoot.values()].map((g) => ({
    scope: g.scope,
    root: g.scope === 'user' ? '~' : g.root,
    entries: g.entries,
    skills: g.skills.size,
    targets: [...g.targets].sort()
  }))

  const oldWindsurf = record.entries.filter((e) => e.targets.includes('windsurf') && e.kind === 'file')
  if (oldWindsurf.length) report.notes.push(say('doctor.note.windsurf', { count: oldWindsurf.length }))

  const legacy = path.join(home, '.codex', 'skills')
  if (existsSync(legacy)) {
    const shared = path.join(home, '.agents', 'skills')
    const dupes = readdirSync(legacy).filter((n) => existsSync(path.join(shared, n)))
    if (dupes.length) problem('codexTwice', { count: dupes.length, list: dupes.slice(0, 5).join(', ') })
  }

  const dir = path.resolve(project || process.cwd())
  const inUse = new Set(record.entries.flatMap((e) => e.targets).map((t) => ALIASES[t] || t))
  for (const a of report.agents) if (a.bin || a.config.length) inUse.add(ALIASES[a.id] || a.id)
  const agents = TARGETS.filter((t) => inUse.has(t))
  report.visibility = skillVisibility({ agents, project: existsSync(dir) ? dir : undefined, env })
  for (const agent of agents) {
    const dupes = report.visibility[agent].duplicates
    if (!dupes.length) continue
    const groups = new Map()
    for (const d of dupes) {
      const key = d.dirs.map(show).join(' + ')
      groups.set(key, [...(groups.get(key) || []), d.name])
    }
    for (const [dirs, names] of groups)
      report.warnings.push(
        say('doctor.warning.twice', { agent: AGENTS[agent].label, count: names.length, dirs, list: few(names) })
      )
  }

  const creds = loadCredentials(env)
  const warning = permissionWarning(creds.__file)
  if (warning) problem('credentials', { file: show(creds.__file), path: creds.__file })
  report.credentials = { file: show(creds.__file), exists: existsSync(creds.__file) }
  for (const [name, tracker] of Object.entries(REGISTRY)) {
    const viaGh = name === 'github' && !(creds.GITHUB_TOKEN || creds.GH_TOKEN) && Boolean(which('gh', env))
    const configured =
      name === 'github' ? Boolean(creds.GITHUB_TOKEN || creds.GH_TOKEN) || viaGh : tracker.configured(creds)
    report.trackers.push({
      name,
      configured,
      via: viaGh ? 'gh CLI (if logged in)' : configured ? 'credentials' : '',
      needs: tracker.env
    })
  }

  report.project = dir
  report.lock = existsSync(dir) ? lockStatus(dir) : { exists: false, entries: [] }
  if (report.lock.error) problem('lock', { file: LOCK_FILE, error: report.lock.error })
  const recordedHere = new Set(
    record.entries.filter((e) => e.scope === 'project' && path.resolve(e.root) === dir).map((e) => e.skill)
  )
  const lockProblems = report.lock.entries.filter(
    (x) => x.state === 'modified' || (x.state === 'missing' && !(x.via === 'agent-skills' && recordedHere.has(x.name)))
  )
  for (const e of lockProblems)
    problem(
      e.state === 'missing' ? 'lockMissing' : 'lockModified',
      { name: e.name, file: LOCK_FILE, list: (e.modified || []).join(', ') },
      e.via === 'agent-skills' ? 'lockRestore' : 'lockOther'
    )
  const describe = (error) => (error.words ? say(error.words.key, error.words.values) : error.message)
  report.hook = hookStatus(dir, { describe })
  report.agentFiles = agentFilesStatus(dir, { env, say })
  report.guard = guardStatus(dir)
  report.testGuard = testGuardStatus(dir)
  report.portableGuard = portableGuardStatus(dir)
  report.warnings.push(...guardWarnings(dir, { env, which, say }))
  report.claudeMd = existsSync(dir) ? claudeMdStatus(dir) : { state: 'none' }
  if (report.claudeMd.state === 'hides')
    report.warnings.push(say('doctor.warning.claudeMd', { pointer: CLAUDE_POINTER }))
  try {
    report.attribution = attributionStatus({ env })
  } catch (error) {
    report.attribution = { error: describe(error) }
  }
  report.recordFile = show(recordFile(env))
  return report
}

export function formatDoctor(r, t = text('en')) {
  const out = []
  out.push(`agent-skills · node ${r.node} · repo ${r.repo}`)
  out.push('', t('doctor.agents'))
  for (const a of r.agents) {
    const bin = a.bin ? path.basename(a.bin).replace(/\.(exe|cmd|bat)$/i, '') : '-'
    out.push(
      `  ${a.label.padEnd(15)} cli ${bin.padEnd(12)} config ${a.config.length ? a.config.join(', ') : '-'}${a.userInstalls ? `  · ${t('doctor.userInstalls', { count: a.userInstalls })}` : ''}`
    )
  }
  out.push('', t('doctor.installs', { file: r.recordFile }))
  if (!r.installs.length) out.push(`  ${t('doctor.noInstalls')}`)
  for (const g of r.installs)
    out.push(
      `  ${g.scope.padEnd(7)} ${g.root}: ${t('doctor.installLine', { count: g.skills, targets: g.targets.join(', ') })}`
    )
  out.push('', t(r.credentials.exists ? 'doctor.trackers' : 'doctor.trackersMissing', { file: r.credentials.file }))
  out.push(
    `  ${r.trackers.map((k) => `${k.name} ${k.configured ? (k.via === 'credentials' ? t('doctor.yes') : t('doctor.via', { via: k.via })) : t('doctor.no')}`).join(' · ')}`
  )
  out.push(`  ${t('doctor.verifyTokens')}`)
  out.push('', t('doctor.project', { project: r.project }))
  if (r.lock?.exists)
    out.push(
      `  ${LOCK_FILE}: ${r.lock.error ? t('doctor.unreadable') : t('doctor.lockLine', { tracked: r.lock.entries.filter((e) => e.state === 'tracked').length, count: r.lock.entries.length })}`
    )
  out.push(`  ${t('doctor.agentFiles')}`)
  for (const a of r.agentFiles.agents)
    out.push(
      `    ${a.label.padEnd(15)} ${a.configured ? t('doctor.configured') : t('doctor.notConfigured', { reasons: a.reasons.join('; ') })}`
    )
  if (r.hook.error) out.push(`  ${t('doctor.hookError', { error: r.hook.error })}`)
  else
    out.push(
      `  ${t('doctor.hook', { state: r.hook.installed ? t(r.hook.chained ? 'doctor.hookChained' : 'doctor.hookInstalled') : t(r.hook.hooksPath ? 'doctor.hookMissingPath' : 'doctor.hookMissing', { path: r.hook.hooksPath }) })}`
    )
  if (r.guard)
    out.push(
      `  ${t('doctor.guard', {
        file: r.guard.file,
        copy: t(`doctor.guard.${r.guard.copy.split(' ')[0]}`),
        wired: r.guard.wired.length ? r.guard.wired.join(', ') : t('doctor.guardNone')
      })}`
    )
  if (r.testGuard)
    out.push(
      `  ${t('doctor.testGuard', {
        file: r.testGuard.file,
        copy: t(`doctor.testGuard.${r.testGuard.copy.split(' ')[0]}`),
        wired: r.testGuard.wired.length ? r.testGuard.wired.join(', ') : t('doctor.guardNone'),
        cannot: r.testGuard.cannot.join(', ')
      })}`
    )
  if (r.portableGuard)
    out.push(
      `  ${t('doctor.portableGuard', {
        file: r.portableGuard.file,
        copy: t(`doctor.portableGuard.${r.portableGuard.copy.split(' ')[0]}`),
        wired: r.portableGuard.wired.length ? r.portableGuard.wired.join(', ') : t('doctor.guardNone')
      })}`
    )
  if (r.attribution?.error) out.push(`  ${t('doctor.attribution', { state: r.attribution.error })}`)
  else
    out.push(
      `  ${t('doctor.attribution', { state: t(r.attribution.off ? 'doctor.attributionOff' : 'doctor.attributionOn') })}`
    )
  const seen = Object.entries(r.visibility)
  if (seen.length)
    out.push(
      '',
      t('doctor.seen'),
      `  ${seen.map(([id, v]) => `${id} ${v.skills}${v.duplicates.length ? ` (${v.duplicates.length} twice)` : ''}`).join(' · ')}`
    )
  if (r.notes.length) out.push('', t('doctor.notes'), ...r.notes.map((n) => `  - ${n}`))
  if (r.warnings.length) out.push('', t('doctor.warnings'), ...r.warnings.map((w) => `  - ${w}`))
  out.push('', r.issues.length ? t('doctor.problems') : t('doctor.noProblems'))
  for (const i of r.issues)
    out.push(`  - ${i.problem[0].toUpperCase()}${i.problem.slice(1)}.`, `    ${t('doctor.fix', { fix: i.fix })}`)
  return out.join('\n')
}
