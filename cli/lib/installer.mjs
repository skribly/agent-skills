/*
 * Applies adapter plans: symlinks or copies skill folders (copies when the CLI runs from an npx or npm package
 * folder, which npm may clean), writes generated files, and keeps a record
 * (~/.config/agent-skills/installs.json) so uninstall removes exactly what was installed and nothing else.
 * Each record entry keeps the origin of the skill (source and sourceType; entries without one are this repository's),
 * and a folder counts as ours only when its hash and its origin match, so a third-party skill never silently
 * replaces one of this repository's or another source's (shadowProblems; --replace lets the person choose it).
 * Symbolic links inside a source folder are never copied. forgetGone drops the entries of every project folder that
 * no longer exists (uninstall --gone), the one fix for the doctor problem "the project no longer exists". A skill
 * folder's entry also keeps its version and the commit of its source checkout (provenance.mjs), read by `audit`.
 * With `merge` a copy that a person changed is joined with the new version (own-changes.mjs) instead of kept old; the
 * entry then holds the hash of the new version, so the copy still counts as changed by hand.
 */

import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import {
  ALIAS_NOTES,
  ALIASES,
  EXPLICIT_NOTES,
  EXPLICIT_TARGETS,
  LEGACY_TARGETS,
  planTarget,
  readerDirs,
  NO_SKILL_TARGETS,
  TARGETS,
  withManualFields
} from './adapters.mjs'
import { LOCK_FILE, lockEntry, updateLock } from './skills-lock.mjs'
import { fail, text } from './lang.mjs'
import { display, homeDir, packaged, recordFile, REPO } from './paths.mjs'
import { loadSkills, MANUAL_SKILLS } from './skills.mjs'
import { baseFiles, dropBases, joinChanges, keepBase, newFiles, placesText, writeJoined } from './own-changes.mjs'
import { provenanceOf } from './provenance.mjs'

export const JUNK = /(^|[\\/])(\.DS_Store|Thumbs\.db|node_modules)$/

export function readRecord(env) {
  try {
    const data = JSON.parse(readFileSync(recordFile(env), 'utf8'))
    return { version: 1, entries: Array.isArray(data.entries) ? data.entries : [] }
  } catch {
    return { version: 1, entries: [] }
  }
}

export function writeRecord(record, env) {
  const file = recordFile(env)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ version: 1, entries: record.entries }, null, 2)}\n`)
}

const lstat = (p) => {
  try {
    return lstatSync(p)
  } catch {
    return null
  }
}

const real = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return null
  }
}

export function hashPath(p, overrides = {}) {
  const st = lstat(p)
  if (!st) return null
  if (st.isSymbolicLink()) return `link:${real(p) || ''}`
  const hash = createHash('sha256')
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir).sort()) {
      if (JUNK.test(name)) continue
      const full = path.join(dir, name)
      const s = lstatSync(full)
      if (s.isDirectory()) walk(full, `${rel}${name}/`)
      else if (!s.isSymbolicLink()) {
        hash.update(`${rel}${name}\0`)
        hash.update(Object.hasOwn(overrides, `${rel}${name}`) ? overrides[`${rel}${name}`] : readFileSync(full))
      }
    }
  }
  if (st.isDirectory()) walk(p, '')
  else hash.update(readFileSync(p))
  return `sha256:${hash.digest('hex')}`
}

export const manualOverrides = (source) => ({
  'SKILL.md': withManualFields(readFileSync(path.join(source, 'SKILL.md'), 'utf8'))
})

const contentHash = (content) => `sha256:${createHash('sha256').update(content).digest('hex')}`

export function removePath(p) {
  const st = lstat(p)
  if (!st) return
  if (st.isSymbolicLink()) {
    try {
      unlinkSync(p)
    } catch {
      rmdirSync(p)
    }
  } else {
    rmSync(p, { recursive: true, force: true })
  }
}

function link(source, dest) {
  mkdirSync(path.dirname(dest), { recursive: true })
  symlinkSync(source, dest, process.platform === 'win32' ? 'junction' : 'dir')
}

export function copyDir(source, dest) {
  mkdirSync(path.dirname(dest), { recursive: true })
  cpSync(source, dest, { recursive: true, filter: (src) => !JUNK.test(src) && !lstatSync(src).isSymbolicLink() })
}

function pruneEmpty(start, stop) {
  let dir = start
  while (dir.startsWith(stop + path.sep) && dir !== stop) {
    try {
      if (readdirSync(dir).length) return
      rmdirSync(dir)
    } catch {
      return
    }
    dir = path.dirname(dir)
  }
}

export function resolveTargetList(value, { legacyWindsurf = false, uninstall = false } = {}) {
  const list = String(value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const extra = [...Object.keys(ALIASES), ...EXPLICIT_TARGETS]
  if (!list.length) throw fail('error.targetMissing', { list: [...TARGETS, ...extra].join(', ') })
  const known = [...TARGETS, ...extra]
  const unknown = list.filter((t) => t !== 'all' && !known.includes(t))
  if (unknown.length) throw fail('error.targetUnknown', { names: unknown.join(', '), list: known.join(', ') })
  const notices = []
  const out = []
  const wantsLegacy = list.includes('all') || list.some((t) => LEGACY_TARGETS.includes(t))
  for (const t of list.includes('all') ? TARGETS : list) {
    if (EXPLICIT_TARGETS.includes(t)) {
      out.push(t)
      if (!uninstall) notices.push(`${t}: ${EXPLICIT_NOTES[t]}`)
    } else if (!ALIASES[t]) out.push(t)
    else if (legacyWindsurf && LEGACY_TARGETS.includes(t)) out.push(t)
    else {
      out.push(ALIASES[t])
      if (!uninstall) notices.push(`${t} is an alias of ${ALIASES[t]}: ${ALIAS_NOTES[t]}`)
    }
  }
  if (legacyWindsurf && list.includes('all')) out.push(...LEGACY_TARGETS)
  if (uninstall && wantsLegacy) out.push(...LEGACY_TARGETS)
  return { targets: [...new Set(out)], notices }
}

export const resolveTargets = (value, options) => resolveTargetList(value, options).targets

export const OWN_SOURCE = {
  source: 'skribly/agent-skills',
  sourceType: 'github',
  skillPath: (s) => `skills/${s.dirName}/SKILL.md`
}

const originOf = (entry) => entry?.origin || { source: OWN_SOURCE.source, sourceType: OWN_SOURCE.sourceType }

const sameOrigin = (a, b) => a.source === b.source && a.sourceType === b.sourceType

export function shadowProblems(skills, origin, { env = process.env, repo = REPO, replace = false } = {}) {
  const own = new Set(loadSkills(repo).map((s) => s.name))
  const entries = readRecord(env).entries
  const errors = []
  for (const skill of skills) {
    if (MANUAL_SKILLS.includes(skill.name) && skill.invocation !== 'manual')
      errors.push(
        `${skill.name}: the name of a manual-only skill (it commits, pushes, posts or merges) needs metadata.invocation: manual`
      )
    if (replace) continue
    if (own.has(skill.name))
      errors.push(
        `${skill.name}: a skill of agent-skills has this name; pass --replace to install ${origin.source} over it`
      )
    const other = entries.find((e) => e.skill === skill.name && !sameOrigin(originOf(e), origin))
    if (other && !own.has(skill.name))
      errors.push(
        `${skill.name}: already installed from ${originOf(other).source}; pass --replace to install ${origin.source} over it`
      )
  }
  return errors
}

export function selectSkills(repo, names, list) {
  const all = list || loadSkills(repo)
  if (!names?.length) return all
  const unknown = names.filter((n) => !all.some((s) => s.name === n))
  if (unknown.length) throw fail('error.skillUnknown', { names: unknown.join(', ') })
  return all.filter((s) => names.includes(s.name))
}

export function install({
  repo = REPO,
  targets,
  scope = 'user',
  project,
  skills: names,
  mode,
  format = 'skills',
  dryRun = false,
  force = false,
  env = process.env,
  skillList,
  lockSource = OWN_SOURCE,
  replace = false,
  merge = false,
  keepMine = false,
  say = text('en')
}) {
  if (merge && force) throw fail('error.mergeOrForce')
  if (keepMine && !merge) throw fail('error.mineNeedsMerge')
  const origin = { source: lockSource.source, sourceType: lockSource.sourceType }
  if (!['user', 'project'].includes(scope)) throw fail('error.scope')
  if (!['skills', 'rules'].includes(format)) throw fail('error.format')
  const home = homeDir(env)
  const root = scope === 'user' ? home : path.resolve(project || process.cwd())
  if (scope === 'project' && !existsSync(root)) throw fail('error.projectMissing', { path: root })
  const how = mode || (scope === 'user' && !packaged(repo) ? 'link' : 'copy')
  const selected = selectSkills(repo, names, skillList)
  const record = readRecord(env)
  const lines = []
  const warnings = []
  let changed = 0
  let skipped = 0
  let conflicts = 0

  const plans = new Map()
  for (const target of targets) {
    const perSkill = new Map()
    if (NO_SKILL_TARGETS.includes(target)) continue
    for (const skill of selected) {
      if (!skill.targets.includes(target)) continue
      const plan = planTarget(target, skill, { scope, root, env, format })
      if (plan.skipped) {
        warnings.push(`${target}: ${plan.skipped}`)
        break
      }
      if (plan.warning) warnings.push(plan.warning)
      perSkill.set(skill.name, [...plan.ops])
    }
    plans.set(target, perSkill)
  }
  if (format === 'skills') reuseReadFolders(plans, { scope, root, env })

  const ops = new Map()
  for (const [target, perSkill] of plans) {
    for (const [name, list] of perSkill) {
      for (const op of list) {
        const existing = ops.get(op.path)
        if (existing) existing.targets.add(target)
        else ops.set(op.path, { ...op, skill: name, targets: new Set([target]) })
      }
    }
  }

  const show = (p) => display(p, { root: scope === 'project' ? root : undefined, home })
  const placed = new Map()
  const place = (op) => {
    if (op.kind === 'dir' && (op.role === 'skill' || op.role === 'shared skill'))
      placed.set(op.skill, [...(placed.get(op.skill) || []), op.path])
  }
  for (const op of ops.values()) {
    const entryIndex = record.entries.findIndex((e) => e.path === op.path)
    const entry = entryIndex >= 0 ? record.entries[entryIndex] : null
    const dirMode = op.manual ? 'copy' : how
    const kindMode = op.kind === 'dir' ? dirMode : 'file'
    const overrides = op.kind === 'dir' && op.manual ? manualOverrides(op.source) : {}
    const desired =
      op.kind === 'file'
        ? contentHash(op.content)
        : dirMode === 'link'
          ? `link:${real(op.source)}`
          : hashPath(op.source, overrides)
    const current = hashPath(op.path)
    const targetsText = [...op.targets].join(', ')

    if (current && current === desired) {
      const recorded =
        entry &&
        entry.hash === desired &&
        entry.mode === kindMode &&
        entry.scope === scope &&
        entry.format === format &&
        path.resolve(entry.root) === root &&
        sameOrigin(originOf(entry), origin) &&
        [...op.targets].every((t) => entry.targets.includes(t))
      if (!dryRun && !recorded)
        upsert(record, entry, entryIndex, op, kindMode, desired, { scope, root, format, origin })
      if (!dryRun && kindMode === 'copy') keepBase(op.source, overrides, desired, env)
      lines.push(`= ${show(op.path)} (${say('install.upToDate', { targets: targetsText })})`)
      place(op)
      continue
    }
    if (current) {
      const unchanged = entry && (entry.hash === current || (entry.mode === 'link' && lstat(op.path)?.isSymbolicLink()))
      const mine = entry && (replace || sameOrigin(originOf(entry), origin))
      const own = mine && !unchanged && kindMode === 'copy' && entry.mode === 'copy' && !current.startsWith('link:')
      if (own && merge) {
        const joined = join(op, entry, desired, { env, repo, keepMine })
        const files = joined.own?.join(', ')
        if (joined.state === 'current' || joined.state === 'joined') {
          if (joined.state === 'joined') changed++
          lines.push(
            `${joined.state === 'joined' ? '~' : '='} ${say(`merge.${joined.state}`, { path: show(op.path), files })}`
          )
          if (dryRun) continue
          writeJoined(op.path, joined.write, op.source)
          keepBase(op.source, overrides, desired, env)
          place(op)
          if (joined.state === 'joined' || ![...op.targets].every((t) => entry.targets.includes(t)))
            upsert(record, entry, entryIndex, op, kindMode, desired, { scope, root, format, origin })
          continue
        }
        skipped++
        conflicts++
        const places = joined.conflicts && placesText(joined.conflicts, say)
        lines.push(
          `! ${say(`merge.${joined.state}`, { path: show(op.path), skill: op.skill, places, reason: joined.reason })}`
        )
        continue
      }
      if (!(unchanged && mine) && !force) {
        skipped++
        const why = !entry
          ? say('install.notOurs')
          : !unchanged
            ? say('install.byHand')
            : say('install.fromSource', { source: originOf(entry).source })
        const kept = own ? 'install.keptOwn' : 'install.kept'
        const flag = unchanged ? '--replace' : '--force'
        lines.push(`! ${say(kept, { path: show(op.path), why, flag, skill: op.skill })}`)
        continue
      }
    }
    const verb = current ? 'update' : 'add'
    const detail =
      op.kind === 'file'
        ? op.role
        : dirMode === 'link'
          ? `link -> ${display(op.source, { home })}`
          : `copy, ${op.role}${op.manual ? ', manual only' : ''}`
    lines.push(`${verb === 'add' ? '+' : '~'} ${show(op.path)} (${targetsText}; ${detail})`)
    changed++
    if (dryRun) continue
    if (current) {
      if (!entry && force) {
        const backup = `${op.path}.bak-agent-skills`
        removePath(backup)
        renameSync(op.path, backup)
        warnings.push(say('install.backedUp', { path: show(op.path), backup: show(backup) }))
      } else {
        removePath(op.path)
      }
    }
    if (op.kind === 'file') {
      mkdirSync(path.dirname(op.path), { recursive: true })
      writeFileSync(op.path, op.content)
    } else if (dirMode === 'link') {
      link(op.source, op.path)
    } else {
      copyDir(op.source, op.path)
      for (const [rel, content] of Object.entries(overrides)) writeFileSync(path.join(op.path, rel), content)
    }
    place(op)
    const written = kindMode === 'copy' ? hashPath(op.path) : desired
    if (kindMode === 'copy') keepBase(op.source, overrides, written, env)
    upsert(record, entry, entryIndex, op, kindMode, written, { scope, root, format, origin })
  }
  if (!dryRun) {
    writeRecord(record, env)
    dropBases(record, env)
  }
  let lock = null
  if (!dryRun && scope === 'project' && format === 'skills' && placed.size) {
    const set = {}
    for (const skill of selected) {
      const dirs = placed.get(skill.name)
      if (!dirs) continue
      const dir =
        dirs.find(
          (d) =>
            path.basename(path.dirname(d)) === 'skills' && path.basename(path.dirname(path.dirname(d))) === '.agents'
        ) || dirs[0]
      set[skill.name] = lockEntry(skill.name, dir, {
        ...lockSource,
        skillPath: typeof lockSource.skillPath === 'function' ? lockSource.skillPath(skill) : lockSource.skillPath
      })
    }
    lock = updateLock(root, { set })
    if (lock.error) warnings.push(say('install.lockError', { file: LOCK_FILE, error: lock.error }))
    else if (lock.written) lines.push(`~ ${say('install.lock', { file: LOCK_FILE, count: Object.keys(set).length })}`)
  }
  return { lines, changed, skipped, conflicts, warnings, root, mode: how, lock }
}

function join(op, entry, desired, { env, repo, keepMine }) {
  try {
    const next = newFiles(op.source, op.manual)
    const base = entry.hash === desired ? next : baseFiles(entry, { env, repo })
    if (!base) return { state: 'unknown' }
    const joined = joinChanges({ dir: op.path, base, next, keepMine })
    if (joined.conflicts.length) return { ...joined, state: 'meets' }
    return { ...joined, state: entry.hash === desired ? 'current' : 'joined' }
  } catch (error) {
    return { state: 'failed', reason: error.message }
  }
}

function reuseReadFolders(plans, { scope, root, env }) {
  for (const [target, perSkill] of plans) {
    if (LEGACY_TARGETS.includes(target)) continue
    const reads = new Set(readerDirs(target, { scope, root, env }).map((d) => path.resolve(d)))
    for (const [name, list] of perSkill) {
      const index = list.findIndex((op) => op.shared || op.reusable)
      if (index < 0) continue
      const other = [...plans]
        .filter(([t]) => t !== target)
        .flatMap(([, m]) => m.get(name) || [])
        .find((op) => op.kind === 'dir' && !op.shared && op.role === 'skill' && reads.has(path.dirname(op.path)))
      if (other) list[index] = other
    }
  }
}

function upsert(record, entry, index, op, mode, hash, { scope, root, format, origin }) {
  const targets = [...new Set([...(entry?.targets || []), ...op.targets])].sort()
  const next = {
    path: op.path,
    kind: op.kind,
    mode,
    skill: op.skill,
    targets,
    scope,
    root,
    format,
    source: op.source || null,
    origin,
    ...(op.kind === 'dir' && op.source ? provenanceOf(op.source) : {}),
    hash,
    installedAt: entry?.installedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
  if (index >= 0) record.entries[index] = next
  else record.entries.push(next)
}

export function forgetGone({ dryRun = false, env = process.env } = {}) {
  const record = readRecord(env)
  const gone = new Map()
  const keep = []
  for (const entry of record.entries) {
    if (entry.scope === 'project' && entry.root && !existsSync(entry.root)) {
      const skills = gone.get(entry.root) || new Set()
      skills.add(entry.skill)
      gone.set(entry.root, skills)
    } else keep.push(entry)
  }
  const roots = [...gone]
    .map(([dir, skills]) => ({ root: dir, count: skills.size }))
    .sort((a, b) => a.root.localeCompare(b.root))
  if (roots.length && !dryRun) {
    writeRecord({ ...record, entries: keep }, env)
    dropBases({ entries: keep }, env)
  }
  return { roots, forgotten: record.entries.length - keep.length }
}

export function uninstall({
  targets,
  scope = 'user',
  project,
  skills: names,
  dryRun = false,
  force = false,
  env = process.env,
  say = text('en')
}) {
  const home = homeDir(env)
  const root = scope === 'user' ? home : path.resolve(project || process.cwd())
  const record = readRecord(env)
  const lines = []
  let removed = 0
  const keep = []
  const show = (p) => display(p, { root: scope === 'project' ? root : undefined, home })
  for (const entry of record.entries) {
    const matches =
      entry.scope === scope &&
      path.resolve(entry.root) === root &&
      (!names?.length || names.includes(entry.skill)) &&
      entry.targets.some((t) => targets.includes(t))
    if (!matches) {
      keep.push(entry)
      continue
    }
    const remaining = entry.targets.filter((t) => !targets.includes(t))
    if (remaining.length) {
      keep.push({ ...entry, targets: remaining })
      lines.push(`= ${say('uninstall.keptFor', { path: show(entry.path), targets: remaining.join(', ') })}`)
      continue
    }
    const current = hashPath(entry.path)
    if (!current) {
      lines.push(`- ${say('uninstall.gone', { path: show(entry.path) })}`)
      continue
    }
    const unchanged = entry.mode === 'link' ? lstat(entry.path)?.isSymbolicLink() : current === entry.hash
    if (!unchanged && !force) {
      keep.push(entry)
      lines.push(`! ${say('uninstall.changed', { path: show(entry.path) })}`)
      continue
    }
    lines.push(`- ${show(entry.path)}`)
    removed++
    if (!dryRun) {
      removePath(entry.path)
      pruneEmpty(path.dirname(entry.path), root)
    }
  }
  if (!dryRun) {
    writeRecord({ entries: keep }, env)
    dropBases({ entries: keep }, env)
  }
  if (!dryRun && scope === 'project' && existsSync(root)) {
    const still = new Set(
      keep.filter((e) => e.scope === 'project' && path.resolve(e.root) === root).map((e) => e.skill)
    )
    const here = record.entries.filter((e) => e.scope === 'project' && path.resolve(e.root) === root)
    const gone = [...new Set(here.map((e) => e.skill))].filter((n) => !still.has(n))
    if (gone.length) {
      const lock = updateLock(root, { remove: gone })
      if (lock.written) lines.push(`~ ${say('uninstall.lock', { file: LOCK_FILE })}`)
    }
  }
  return { lines, removed, root }
}

export function sync({
  repo = REPO,
  skills: names,
  dryRun = false,
  merge = false,
  keepMine = false,
  env = process.env,
  say = text('en')
}) {
  if (keepMine && !merge) throw fail('error.mineNeedsMerge')
  const all = readRecord(env).entries
  const missing = (names ?? []).filter((n) => !all.some((e) => e.skill === n))
  if (missing.length) throw fail('error.skillNotInstalled', { name: missing.join(', ') })
  const record = { entries: names?.length ? all.filter((e) => names.includes(e.skill)) : all }
  const groups = new Map()
  for (const e of record.entries) {
    const key = `${e.scope}|${e.root}|${e.format || 'skills'}`
    const g = groups.get(key) || {
      scope: e.scope,
      root: e.root,
      format: e.format || 'skills',
      modes: new Set(),
      targets: new Set(),
      skills: new Set()
    }
    if (e.kind === 'dir') g.modes.add(e.mode)
    e.targets.forEach((t) => g.targets.add(t))
    g.skills.add(e.skill)
    groups.set(key, g)
  }
  const results = []
  for (const g of groups.values()) {
    if (g.scope === 'project' && !existsSync(g.root)) {
      results.push({
        root: g.root,
        lines: [`! ${say('sync.projectGone', { root: g.root })}`],
        changed: 0
      })
      continue
    }
    const available = new Set(loadSkills(repo).map((s) => s.name))
    const skills = [...g.skills].filter((s) => available.has(s))
    const mode = g.modes.size === 1 ? [...g.modes][0] : undefined
    results.push(
      install({
        repo,
        targets: [...g.targets],
        scope: g.scope,
        project: g.root,
        skills,
        mode,
        format: g.format,
        dryRun,
        merge,
        keepMine,
        env,
        say
      })
    )
  }
  return results
}
