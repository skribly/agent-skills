/*
 * Provenance of an installed skill and the audit of every recorded install. `provenanceOf(source)` reads the version
 * from the skill's SKILL.md front matter and the commit of the git checkout the skill comes from, by reading `.git`
 * files only (HEAD, the loose ref, packed-refs and the `commondir` of a worktree), so no program is started; a value
 * that cannot be read is null. `audit` walks the record of installs.json and compares each recorded path with its
 * recorded hash: `ok`, `modified` (the content or the link target changed), `missing` (the path is gone), plus
 * `unknown` for a skill folder beside a recorded one that the record does not name (installed by hand or by another
 * tool). Only modified and missing are problems; unknown is reported for the person to judge.
 * An install also records where the skill came from: `repository` (the URL of the checkout's `origin` remote, without
 * any user name or password), `tag` (a tag that points at the commit, read from loose refs and packed-refs; an
 * annotated loose tag is not peeled, so it stays null) and `tree` (the content hash of the source folder).
 * `auditAgainst(reference)` compares the installed skills with a reference set, a local folder or a repository that
 * `fetchSource` clones: `same`, `modified` (content differs; both hashes and the differing files are listed),
 * `added` (installed, not in the reference) and `missing` (in the reference, not installed or its copy is gone).
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from './frontmatter.mjs'
import { hashPath, JUNK, manualOverrides, readRecord } from './installer.mjs'
import { display, homeDir } from './paths.mjs'
import { fetchSource, loadSource } from './sources.mjs'

const readText = (file) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

export function versionOf(source) {
  const text = readText(path.join(source, 'SKILL.md'))
  if (text === null) return null
  try {
    const version = parseFrontmatter(text).data?.metadata?.version
    return typeof version === 'string' && version ? version : null
  } catch {
    return null
  }
}

function gitDirOf(start) {
  let dir = path.resolve(start)
  for (;;) {
    const dotGit = path.join(dir, '.git')
    try {
      const st = statSync(dotGit)
      if (st.isDirectory()) return dotGit
      const pointer = readText(dotGit)?.match(/^gitdir:\s*(.+)\s*$/m)?.[1]
      if (pointer) return path.resolve(dir, pointer)
    } catch {}
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

const SHA = /^[0-9a-f]{40,64}$/

function gitDirsOf(source) {
  const gitDir = gitDirOf(source)
  if (!gitDir) return []
  const common = readText(path.join(gitDir, 'commondir'))?.trim()
  return [gitDir, ...(common ? [path.resolve(gitDir, common)] : [])]
}

export function commitOf(source) {
  const dirs = gitDirsOf(source)
  if (!dirs.length) return null
  const head = readText(path.join(dirs[0], 'HEAD'))?.trim()
  if (!head) return null
  if (SHA.test(head)) return head
  const ref = head.match(/^ref:\s*(refs\/[^\s]+)$/)?.[1]
  if (!ref || ref.split('/').includes('..')) return null
  for (const dir of dirs) {
    const loose = readText(path.join(dir, ...ref.split('/')))?.trim()
    if (loose && SHA.test(loose)) return loose
  }
  for (const dir of dirs) {
    for (const line of (readText(path.join(dir, 'packed-refs')) ?? '').split('\n')) {
      const [sha, name] = line.trim().split(' ')
      if (name === ref && SHA.test(sha)) return sha
    }
  }
  return null
}

const looseTags = (dir, prefix = '') => {
  let entries = []
  try {
    entries = readdirSync(path.join(dir, 'refs', 'tags', ...prefix.split('/').filter(Boolean)), { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((e) =>
    e.isDirectory()
      ? looseTags(dir, `${prefix}${e.name}/`)
      : [
          {
            name: `${prefix}${e.name}`,
            sha: readText(path.join(dir, 'refs', 'tags', ...prefix.split('/').filter(Boolean), e.name))?.trim()
          }
        ]
  )
}

export function tagOf(source, commit = commitOf(source)) {
  if (!commit) return null
  const found = []
  for (const dir of gitDirsOf(source)) {
    for (const t of looseTags(dir)) if (t.sha === commit) found.push(t.name)
    let last = null
    for (const line of (readText(path.join(dir, 'packed-refs')) ?? '').split('\n')) {
      const text = line.trim()
      if (text.startsWith('^')) {
        if (last && text.slice(1) === commit) found.push(last)
        continue
      }
      const [sha, name] = text.split(' ')
      last = name?.startsWith('refs/tags/') ? name.slice('refs/tags/'.length) : null
      if (last && sha === commit) found.push(last)
    }
  }
  return [...new Set(found)].sort()[0] ?? null
}

const withoutCredentials = (url) => {
  try {
    const u = new URL(url)
    u.username = ''
    u.password = ''
    return u.toString()
  } catch {
    return url
  }
}

export function repositoryOf(source) {
  for (const dir of gitDirsOf(source)) {
    let inOrigin = false
    for (const line of (readText(path.join(dir, 'config')) ?? '').split('\n')) {
      const text = line.trim()
      if (text.startsWith('[')) inOrigin = /^\[remote\s+"origin"\]$/.test(text)
      else if (inOrigin) {
        const url = text.match(/^url\s*=\s*(.+)$/)?.[1]?.trim()
        if (url) return withoutCredentials(url)
      }
    }
  }
  return null
}

export function provenanceOf(source) {
  if (!source) return { version: null, commit: null, tag: null, repository: null, tree: null }
  const commit = commitOf(source)
  return {
    version: versionOf(source),
    commit,
    tag: tagOf(source, commit),
    repository: repositoryOf(source),
    tree: hashPath(source)
  }
}

const exists = (p) => {
  try {
    lstatSync(p)
    return true
  } catch {
    return false
  }
}

export function audit({ env = process.env } = {}) {
  const home = homeDir(env)
  const show = (p) => display(p, { home })
  const record = readRecord(env)
  const items = []
  const recorded = new Set(record.entries.map((e) => path.resolve(e.path)))
  const parents = new Set()
  for (const e of record.entries) {
    const base = { skill: e.skill, path: show(e.path), kind: e.kind, mode: e.mode, scope: e.scope }
    const origin = {
      source: e.origin?.source ?? 'skribly/agent-skills',
      version: e.version ?? null,
      commit: e.commit ?? null,
      tag: e.tag ?? null,
      tree: e.tree ?? null
    }
    if (!exists(e.path)) {
      items.push({ ...base, ...origin, state: 'missing' })
      continue
    }
    if (e.kind === 'dir' && e.skill) parents.add(path.dirname(path.resolve(e.path)))
    items.push({ ...base, ...origin, state: hashPath(e.path) === e.hash ? 'ok' : 'modified' })
  }
  for (const parent of parents) {
    let names = []
    try {
      names = readdirSync(parent)
    } catch {}
    for (const name of names.sort()) {
      const full = path.join(parent, name)
      if (recorded.has(full) || !existsSync(path.join(full, 'SKILL.md'))) continue
      items.push({
        skill: name,
        path: show(full),
        kind: 'dir',
        mode: null,
        scope: null,
        source: null,
        version: null,
        commit: null,
        tag: null,
        tree: null,
        state: 'unknown'
      })
    }
  }
  const count = (state) => items.filter((i) => i.state === state).length
  return {
    items,
    ok: count('ok'),
    modified: count('modified'),
    missing: count('missing'),
    unknown: count('unknown'),
    problems: count('modified') + count('missing')
  }
}

export function formatAudit(report, say) {
  const mark = { ok: '=', modified: '!', missing: 'x', unknown: '?' }
  const lines = report.items.map((i) => {
    const from = i.source
      ? ` · ${i.source}${i.version ? ` ${i.version}` : ''}${i.tag ? ` ${i.tag}` : ''}${i.commit ? ` @${i.commit.slice(0, 12)}` : ''}`
      : ''
    return `${mark[i.state]} ${i.skill} ${say(`audit.${i.state}`)} ${i.path}${from}`
  })
  if (!report.items.length) lines.push(say('audit.none'))
  lines.push(say('audit.total', report))
  return lines.join('\n')
}

const contentPath = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return null
  }
}

function fileHashes(dir) {
  const out = new Map()
  const walk = (d, rel) => {
    for (const name of readdirSync(d).sort()) {
      if (JUNK.test(name)) continue
      const full = path.join(d, name)
      const st = lstatSync(full)
      if (st.isDirectory()) walk(full, `${rel}${name}/`)
      else if (!st.isSymbolicLink())
        out.set(`${rel}${name}`, createHash('sha256').update(readFileSync(full)).digest('hex'))
    }
  }
  walk(dir, '')
  return out
}

function differingFiles(installed, reference) {
  const a = fileHashes(installed)
  const b = fileHashes(reference)
  return [...new Set([...a.keys(), ...b.keys()])].sort().filter((rel) => a.get(rel) !== b.get(rel))
}

function compareCopy(copy, reference) {
  const dir = contentPath(copy)
  if (!dir) return { state: 'missing', installed: null }
  const installed = hashPath(dir)
  const plain = hashPath(reference)
  if (installed === plain) return { state: 'same', installed }
  let manual = null
  try {
    manual = hashPath(reference, manualOverrides(reference))
  } catch {}
  if (installed === manual) return { state: 'same', installed }
  return { state: 'modified', installed, reference: plain, files: differingFiles(dir, reference) }
}

export function auditAgainst(reference, { env = process.env, project, fetchWith = fetchSource } = {}) {
  const home = homeDir(env)
  const show = (p) => display(p, { home })
  const fetched = fetchWith(reference, { env })
  try {
    const { skills } = loadSource(fetched.dir)
    const wanted = new Map(skills.map((s) => [s.name, s.dir]))
    const root = project ? path.resolve(project) : null
    const copies = new Map()
    for (const e of readRecord(env).entries) {
      if (e.kind !== 'dir' || !e.skill) continue
      if (root ? e.scope !== 'project' || path.resolve(e.root) !== root : e.scope !== 'user') continue
      copies.set(e.skill, [...(copies.get(e.skill) || []), e.path])
    }
    const items = []
    for (const skill of [...new Set([...wanted.keys(), ...copies.keys()])].sort()) {
      const refDir = wanted.get(skill)
      const paths = copies.get(skill) || []
      if (!refDir) {
        items.push({ skill, state: 'added', path: show(paths[0]), installed: null, reference: null, files: [] })
        continue
      }
      const results = paths.map((p) => ({ path: p, ...compareCopy(p, refDir) }))
      const present = results.filter((r) => r.state !== 'missing')
      const worst = present.find((r) => r.state === 'modified') || present[0]
      if (!worst) {
        items.push({
          skill,
          state: 'missing',
          path: paths[0] ? show(paths[0]) : null,
          installed: null,
          reference: hashPath(refDir),
          files: []
        })
        continue
      }
      items.push({
        skill,
        state: worst.state,
        path: show(worst.path),
        installed: worst.installed,
        reference: worst.reference ?? worst.installed,
        files: worst.files || []
      })
    }
    const count = (state) => items.filter((i) => i.state === state).length
    return {
      reference: fetched.kind === 'local' ? show(fetched.dir) : reference,
      commit: commitOf(fetched.dir),
      scope: root ? show(root) : 'user',
      items,
      same: count('same'),
      modified: count('modified'),
      added: count('added'),
      missing: count('missing'),
      problems: count('modified') + count('missing')
    }
  } finally {
    fetched.cleanup()
  }
}

export function formatAuditAgainst(report, say) {
  const mark = { same: '=', modified: '!', added: '+', missing: 'x' }
  const short = (h) => (h ? h.replace(/^sha256:/, '').slice(0, 12) : '-')
  const lines = [
    say('audit.against.header', {
      reference: report.reference,
      scope: report.scope,
      commit: report.commit ? ` @${report.commit.slice(0, 12)}` : ''
    })
  ]
  for (const i of report.items) {
    const where = i.path ? ` ${i.path}` : ''
    lines.push(`${mark[i.state]} ${i.skill} ${say(`audit.against.${i.state}`)}${where}`)
    if (i.state === 'modified') {
      lines.push(`    ${say('audit.against.hashes', { installed: short(i.installed), reference: short(i.reference) })}`)
      if (i.files.length) lines.push(`    ${say('audit.against.files', { files: i.files.join(', ') })}`)
    }
  }
  lines.push(say('audit.against.total', report))
  return lines.join('\n')
}
