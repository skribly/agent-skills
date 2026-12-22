#!/usr/bin/env node
/*
 * The nightly report of one repository: runs the night's checks (tests, lint, types, build), the dependency audit and
 * the outdated list of its package manager, counts the agent runs of the last day (.agent-ci/out files and agent/*
 * branches) and writes a short Markdown report, one line per item with its state, time and the first error line.
 * Copy it to .skribly/nightly-report.mjs and start it from a timer on your own server (README.md next to this file);
 * it needs Node 20 or newer and git, and nothing else.
 * The checks come from .skribly/nightly.json ({"checks": [{"name": "tests", "run": ["npm", "test"]}]}), else from the
 * commands of .skribly/project.json that are plain words (a command with shell syntax is skipped and named). Every
 * program starts with an argument array and never through a shell, each with a timeout; its output stays in the
 * report only as one short line. The report goes to .skribly/reports/nightly-<date>.md (--out changes it) and to
 * standard output; the exit code is 1 when a check failed and --strict is given, else 0.
 * Usage: node nightly-report.mjs [--dir <repo>] [--out <file>] [--since 24h] [--timeout 15m] [--strict] [--json]
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PLAIN = /^[A-Za-z0-9_./:@=+-]+$/
const MAX_LINE = 200
const STATES = { ok: 'ok', fail: 'FAIL', warn: 'warn', skip: 'skip' }

const json = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function duration(text, fallback) {
  const m = String(text ?? '').match(/^(\d+)(s|m|h)?$/)
  if (!m) return fallback
  return Number(m[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[m[2] || 's']
}

export function plainCommand(line) {
  if (typeof line !== 'string' || !line.trim()) return null
  const words = line.trim().split(/\s+/)
  return words.every((w) => PLAIN.test(w)) ? words : null
}

export function checksFor(dir) {
  const own = json(path.join(dir, '.skribly', 'nightly.json'))
  if (Array.isArray(own?.checks))
    return own.checks
      .filter((c) => c && typeof c.name === 'string' && Array.isArray(c.run) && c.run.length)
      .map((c) => ({ name: c.name, run: c.run.map(String) }))
  const commands = json(path.join(dir, '.skribly', 'project.json'))?.commands || {}
  const out = []
  for (const name of ['test', 'lint', 'typecheck', 'build']) {
    if (!commands[name]) continue
    const run = plainCommand(commands[name])
    out.push(run ? { name, run } : { name, skip: 'the command uses shell syntax; list it in .skribly/nightly.json' })
  }
  return out
}

export function firstProblem(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const hit = lines.find((l) => /(error|fail|✖|not ok|exception)/i.test(l)) || lines.at(-1) || ''
  return hit.slice(0, MAX_LINE)
}

function run(dir, argv, timeout) {
  const started = Date.now()
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: dir,
    encoding: 'utf8',
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, CI: '1', FORCE_COLOR: '0' }
  })
  return {
    code: r.error ? null : r.status,
    timedOut: r.error?.code === 'ETIMEDOUT',
    missing: r.error?.code === 'ENOENT',
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    ms: Date.now() - started
  }
}

function audit(dir, timeout) {
  if (existsSync(path.join(dir, 'package-lock.json'))) {
    const r = run(dir, ['npm', 'audit', '--json', '--omit=dev'], timeout)
    const v = (() => {
      try {
        return JSON.parse(r.stdout).metadata?.vulnerabilities
      } catch {
        return null
      }
    })()
    if (!v) return { name: 'audit (npm)', state: 'warn', detail: r.missing ? 'npm not found' : firstProblem(r.stderr) }
    const high = (v.high || 0) + (v.critical || 0)
    return {
      name: 'audit (npm)',
      state: high ? 'fail' : v.moderate ? 'warn' : 'ok',
      detail: `critical ${v.critical || 0}, high ${v.high || 0}, moderate ${v.moderate || 0}, low ${v.low || 0}`,
      ms: r.ms
    }
  }
  if (existsSync(path.join(dir, 'composer.lock'))) {
    const r = run(dir, ['composer', 'audit', '--format=json', '--no-interaction'], timeout)
    let count = null
    try {
      count = Object.values(JSON.parse(r.stdout).advisories || {}).flat().length
    } catch {}
    if (count === null)
      return {
        name: 'audit (composer)',
        state: 'warn',
        detail: r.missing ? 'composer not found' : firstProblem(r.stderr)
      }
    return { name: 'audit (composer)', state: count ? 'fail' : 'ok', detail: `${count} advisories`, ms: r.ms }
  }
  return null
}

function outdated(dir, timeout) {
  if (!existsSync(path.join(dir, 'package-lock.json'))) return null
  const r = run(dir, ['npm', 'outdated', '--json'], timeout)
  let list = null
  try {
    list = JSON.parse(r.stdout || '{}')
  } catch {}
  if (!list)
    return { name: 'updates (npm)', state: 'warn', detail: r.missing ? 'npm not found' : firstProblem(r.stderr) }
  const major = Object.values(list).filter(
    (p) => String(p.current || '').split('.')[0] !== String(p.latest || '').split('.')[0]
  ).length
  const total = Object.keys(list).length
  return { name: 'updates (npm)', state: total ? 'warn' : 'ok', detail: `${total} outdated, ${major} major`, ms: r.ms }
}

function agentRuns(dir, since) {
  const cutoff = Date.now() - since
  const outDir = path.join(dir, '.agent-ci', 'out')
  let files = 0
  if (existsSync(outDir))
    for (const f of readdirSync(outDir)) if (statSync(path.join(outDir, f)).mtimeMs >= cutoff) files++
  const r = spawnSync(
    'git',
    [
      'for-each-ref',
      '--format=%(committerdate:unix) %(refname:short)',
      'refs/heads/agent',
      'refs/remotes/origin/agent'
    ],
    { cwd: dir, encoding: 'utf8' }
  )
  const branches = new Set(
    String(r.stdout || '')
      .split('\n')
      .filter(Boolean)
      .filter((l) => Number(l.split(' ')[0]) * 1000 >= cutoff)
      .map((l) => l.split(' ')[1].replace(/^origin\//, ''))
  )
  return {
    name: 'agent runs',
    state: 'ok',
    detail: `${branches.size} agent branch(es) updated, ${files} report file(s)`
  }
}

const localDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

export function nightly({ dir = process.cwd(), since = 86_400_000, timeout = 900_000, now = new Date() } = {}) {
  const items = []
  for (const c of checksFor(dir)) {
    if (c.skip) {
      items.push({ name: c.name, state: 'skip', detail: c.skip })
      continue
    }
    const r = run(dir, c.run, timeout)
    const state = r.code === 0 ? 'ok' : 'fail'
    const detail = r.missing
      ? `${c.run[0]} not found`
      : r.timedOut
        ? `timed out after ${Math.round(timeout / 60_000)} min`
        : state === 'ok'
          ? ''
          : firstProblem(`${r.stdout}\n${r.stderr}`)
    items.push({ name: c.name, state, detail, ms: r.ms })
  }
  for (const item of [audit(dir, timeout), outdated(dir, timeout), agentRuns(dir, since)]) if (item) items.push(item)
  const head = spawnSync('git', ['log', '-1', '--format=%h %s'], { cwd: dir, encoding: 'utf8' }).stdout?.trim() || ''
  return {
    repo: path.basename(dir),
    date: localDay(now),
    head,
    items,
    failed: items.filter((i) => i.state === 'fail').length
  }
}

export function markdown(report) {
  const lines = [
    `# Nightly report: ${report.repo}, ${report.date}`,
    '',
    `${report.failed ? `${report.failed} failing` : 'All green'} · at ${report.head || 'no commit'}`,
    '',
    '| Item | State | Time | Detail |',
    '| --- | --- | ---: | --- |'
  ]
  for (const i of report.items) {
    const time = i.ms === undefined ? '' : `${Math.round(i.ms / 1000)} s`
    lines.push(`| ${i.name} | ${STATES[i.state]} | ${time} | ${String(i.detail || '').replace(/\|/g, '\\|')} |`)
  }
  return `${lines.join('\n')}\n`
}

function main(argv) {
  const opt = (name) => {
    const at = argv.indexOf(`--${name}`)
    return at === -1 ? undefined : argv[at + 1]
  }
  const dir = path.resolve(opt('dir') || '.')
  const report = nightly({ dir, since: duration(opt('since'), 86_400_000), timeout: duration(opt('timeout'), 900_000) })
  const text = markdown(report)
  const out = opt('out') ? path.resolve(opt('out')) : path.join(dir, '.skribly', 'reports', `nightly-${report.date}.md`)
  mkdirSync(path.dirname(out), { recursive: true })
  writeFileSync(out, text)
  process.stdout.write(argv.includes('--json') ? `${JSON.stringify(report, null, 2)}\n` : text)
  return argv.includes('--strict') && report.failed ? 1 : 0
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}
if (isMain()) process.exitCode = main(process.argv.slice(2))
