/*
 * Keeps what a person changed in an installed skill while the skill moves to a new version. An install that copies a
 * skill also keeps the copy as it was written (bases/<content hash> beside installs.json, one folder per version in
 * use, dropped with the last record entry that names it), so three texts are known later: the version the changes
 * started from, the person's own copy, and the new version. For a copy made before that folder existed the first one
 * is read from the git history of the checkout at the recorded commit, and used only when its hash is the recorded one.
 * `joinChanges` joins the three file by file the way git does (`git merge-file`). A skill with a place that both sides
 * changed is left whole as it was, with the file and the person's line of each such place; `keepMine` settles those
 * places for the person's text. A symbolic link in the copy is never written through. `ownChanges` is the report of
 * `agent-skills diff`: the person's changes and those of the new version, as two unified diffs.
 */

import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { copyDir, hashPath, JUNK, manualOverrides, OWN_SOURCE, readRecord } from './installer.mjs'
import { fail } from './lang.mjs'
import { basesDir, display, homeDir, REPO } from './paths.mjs'
import { loadSkills } from './skills.mjs'

const BASE = /^[0-9a-f]{64}$/
const COMMIT = /^[0-9a-f]{40,64}$/
const baseName = (hash) => String(hash ?? '').replace(/^sha256:/, '')

export function keepBase(source, overrides, hash, env) {
  const name = baseName(hash)
  const dest = path.join(basesDir(env), name)
  if (!BASE.test(name) || existsSync(dest)) return
  const unfinished = `${dest}.${process.pid}`
  try {
    copyDir(source, unfinished)
    for (const [rel, content] of Object.entries(overrides)) writeFileSync(path.join(unfinished, rel), content)
    renameSync(unfinished, dest)
  } catch {
    rmSync(unfinished, { recursive: true, force: true })
  }
}

export function dropBases(record, env) {
  const wanted = new Set(record.entries.map((e) => baseName(e.hash)))
  let names = []
  try {
    names = readdirSync(basesDir(env))
  } catch {}
  for (const name of names)
    if (BASE.test(name) && !wanted.has(name)) rmSync(path.join(basesDir(env), name), { recursive: true, force: true })
}

function git(args, options = {}) {
  const r = spawnSync('git', args, { maxBuffer: 64 * 1024 * 1024, ...options })
  if (r.error) throw fail('error.gitMerge', { reason: r.error.message })
  return r
}

function filesOf(dir, overrides = {}) {
  const files = new Map()
  const walk = (at, rel) => {
    for (const name of readdirSync(at).sort()) {
      if (JUNK.test(name)) continue
      const full = path.join(at, name)
      const st = lstatSync(full)
      const key = `${rel}${name}`
      if (st.isDirectory()) walk(full, `${key}/`)
      else if (st.isFile())
        files.set(key, Object.hasOwn(overrides, key) ? Buffer.from(overrides[key]) : readFileSync(full))
    }
  }
  walk(dir, '')
  return files
}

function writeFiles(files, dir) {
  mkdirSync(dir, { recursive: true })
  for (const [rel, content] of files) {
    const file = path.join(dir, ...rel.split('/'))
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
}

function inTemp(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-own-'))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function fromHistory(entry, repo) {
  if (!COMMIT.test(entry.commit ?? '') || !entry.source || !existsSync(entry.source)) return null
  const rel = path.relative(repo, entry.source)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  const listed = git(['ls-tree', '-r', '-z', '--name-only', entry.commit, '--', '.'], { cwd: entry.source })
  const names = listed.status === 0 ? listed.stdout.toString('utf8').split('\0').filter(Boolean) : []
  if (!names.length) return null
  const files = new Map()
  for (const name of names) {
    const blob = git(['cat-file', 'blob', `${entry.commit}:./${name}`], { cwd: entry.source })
    if (blob.status !== 0 || name.split('/').includes('..')) return null
    files.set(name, blob.stdout)
  }
  return inTemp((dir) => {
    writeFiles(files, dir)
    if (hashPath(dir) === entry.hash) return filesOf(dir)
    if (!files.has('SKILL.md')) return null
    const manual = manualOverrides(dir)
    return hashPath(dir, manual) === entry.hash ? filesOf(dir, manual) : null
  })
}

export function baseFiles(entry, { env = process.env, repo = REPO } = {}) {
  const dir = path.join(basesDir(env), baseName(entry.hash))
  if (BASE.test(baseName(entry.hash)) && existsSync(dir) && hashPath(dir) === entry.hash) return filesOf(dir)
  return fromHistory(entry, repo)
}

const same = (a, b) => (a && b ? a.equals(b) : a === b)
const START = '<<<<<<< '
const MIDDLE = '======='

function placesOf(merged, mine) {
  const own = mine.toString('utf8').split('\n')
  const lines = merged.toString('utf8').split('\n')
  const places = []
  let from = 0
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(START)) continue
    const end = lines.indexOf(MIDDLE, i)
    const block = lines.slice(i + 1, end < 0 ? undefined : end)
    const text = block.length ? block : lines.slice(i - 1, i)
    let at = from
    while (at < own.length && !text.every((line, k) => own[at + k] === line)) at++
    if (at < own.length) {
      places.push(at + 1)
      from = at + text.length
    }
  }
  return places
}

function joinText(base, mine, next, keepMine) {
  return inTemp((dir) => {
    writeFiles(
      new Map([
        ['mine', mine],
        ['base', base],
        ['next', next]
      ]),
      dir
    )
    const args = ['-c', 'merge.conflictStyle=merge', 'merge-file', '-p', '-q']
    const r = git([...args, ...(keepMine ? ['--ours'] : []), 'mine', 'base', 'next'], { cwd: dir })
    if (r.status === null || r.status > 127) throw fail('error.gitMerge', { reason: String(r.stderr).trim() })
    return r.status ? { lines: placesOf(r.stdout, mine) } : { content: r.stdout }
  })
}

function blocked(dir, rel) {
  let at = dir
  const parts = rel.split('/')
  for (const [i, part] of parts.entries()) {
    at = path.join(at, part)
    const st = lstatSync(at, { throwIfNoEntry: false })
    if (!st) return false
    if (i < parts.length - 1 ? !st.isDirectory() : !st.isFile()) return true
  }
  return false
}

const binary = (...contents) => contents.some((c) => c.includes(0))

export function joinChanges({ dir, base, next, keepMine = false }) {
  const mine = filesOf(dir)
  const own = []
  const write = new Map()
  const conflicts = []
  for (const file of [...new Set([...base.keys(), ...mine.keys(), ...next.keys()])].sort()) {
    const [b, m, n] = [base.get(file), mine.get(file), next.get(file)]
    if (!same(b, m)) own.push(file)
    if (same(b, n) || same(m, n)) continue
    const meets = (why, lines = []) => {
      if (!keepMine) conflicts.push({ file, why, lines })
    }
    if (blocked(dir, file)) conflicts.push({ file, why: 'link', lines: [] })
    else if (same(b, m)) write.set(file, n ?? null)
    else if (!b) meets('both')
    else if (!m) meets('goneHere')
    else if (!n) meets('goneThere')
    else if (binary(b, m, n)) meets('binary')
    else {
      const joined = joinText(b, m, n, keepMine)
      if (joined.content) write.set(file, joined.content)
      else meets('lines', joined.lines)
    }
  }
  return { own, write, conflicts }
}

export function writeJoined(dir, write, source) {
  for (const [rel, content] of write) {
    const file = path.join(dir, ...rel.split('/'))
    if (content === null) {
      rmSync(file, { force: true })
      continue
    }
    mkdirSync(path.dirname(file), { recursive: true })
    const from = path.join(source, ...rel.split('/'))
    if (!existsSync(file) && existsSync(from)) copyFileSync(from, file)
    writeFileSync(file, content)
  }
}

export const newFiles = (source, manual) => filesOf(source, manual ? manualOverrides(source) : {})

export const placesText = (conflicts, say) =>
  conflicts
    .map((c) =>
      say(`merge.${c.why === 'lines' && !c.lines.length ? 'both' : c.why}`, { ...c, lines: c.lines.join(', ') })
    )
    .join('; ')

function unified(from, to, names) {
  return inTemp((dir) => {
    const differ = [...new Set([...from.keys(), ...to.keys()])].filter((f) => !same(from.get(f), to.get(f)))
    const only = (files) => new Map(differ.filter((f) => files.has(f)).map((f) => [f, files.get(f)]))
    writeFiles(only(from), path.join(dir, names[0]))
    writeFiles(only(to), path.join(dir, names[1]))
    const args = ['-c', 'core.quotePath=false', '-c', 'core.autocrlf=false', 'diff', '--no-index', '--no-color']
    const r = git([...args, '--no-ext-diff', '--no-textconv', '--no-renames', '--no-prefix', '--', ...names], {
      cwd: dir
    })
    if (r.status === null || r.status > 1) throw fail('error.gitMerge', { reason: String(r.stderr).trim() })
    return r.stdout.toString('utf8')
  })
}

export function ownChanges({ skill, project, repo = REPO, env = process.env } = {}) {
  const home = homeDir(env)
  const root = project ? path.resolve(project) : null
  const entries = readRecord(env).entries.filter(
    (e) =>
      e.kind === 'dir' &&
      (!skill || e.skill === skill) &&
      (!root || (e.scope === 'project' && path.resolve(e.root) === root))
  )
  if (skill && !entries.length) throw fail('error.skillNotInstalled', { name: skill })
  const library = new Map(loadSkills(repo).map((s) => [s.name, s]))
  const copies = []
  for (const e of entries) {
    const source = e.origin?.source ?? OWN_SOURCE.source
    const from = source === OWN_SOURCE.source ? library.get(e.skill) : null
    const copy = {
      skill: e.skill,
      path: display(e.path, { home }),
      source,
      version: e.version ?? null,
      newVersion: from?.version ?? null
    }
    const now = hashPath(e.path)
    if (!now) copies.push({ ...copy, state: 'missing' })
    else if (now.startsWith('link:')) copies.push({ ...copy, state: 'link' })
    else if (now === e.hash) copies.push({ ...copy, state: 'unchanged' })
    else {
      const mine = filesOf(e.path)
      const next = from ? newFiles(from.dir, from.invocation === 'manual') : null
      const base = baseFiles(e, { env, repo })
      if (!base) {
        const yours = skill && next ? unified(next, mine, ['new', 'yours']) : null
        copies.push({ ...copy, state: 'unknown', files: [], yours, incoming: null, conflicts: [] })
        continue
      }
      const joined = joinChanges({ dir: e.path, base, next: next ?? base })
      copies.push({
        ...copy,
        state: 'changed',
        files: joined.own,
        yours: skill ? unified(base, mine, ['installed', 'yours']) : null,
        incoming: skill && next ? unified(base, next, ['installed', 'new']) : null,
        news: [...joined.write.keys(), ...joined.conflicts.map((c) => c.file)].sort(),
        conflicts: joined.conflicts
      })
    }
  }
  return { skill: skill ?? null, copies }
}

export function formatOwnChanges(report, say) {
  const lines = []
  const changed = report.copies.filter((c) => c.state === 'changed' || c.state === 'unknown')
  for (const c of report.skill ? report.copies : changed) {
    const versions = c.newVersion && c.newVersion !== c.version ? `${c.version ?? '?'} -> ${c.newVersion}` : c.version
    lines.push(
      `${c.path}${versions ? ` (${versions})` : ''}: ${say(`diff.${c.state}`, { files: c.files?.join(', ') })}`
    )
    if (!report.skill) continue
    if (c.yours) lines.push('', `${say(c.state === 'unknown' ? 'diff.against' : 'diff.yours')}:`, c.yours.trimEnd())
    if (c.incoming) lines.push('', `${say('diff.incoming')}:`, c.incoming.trimEnd())
    if (c.state === 'changed') {
      const own = c.source === OWN_SOURCE.source
      const next = !own ? 'other' : c.conflicts.length ? 'meets' : c.news.length ? 'joins' : 'nothingNew'
      lines.push('', say(`diff.${next}`, { places: placesText(c.conflicts, say), skill: c.skill, source: c.source }))
    }
    lines.push('')
  }
  if (!report.skill) lines.push(changed.length ? say('diff.hint') : say('diff.none'))
  return lines.join('\n').trimEnd()
}
