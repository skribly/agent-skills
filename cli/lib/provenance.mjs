/*
 * Provenance of an installed skill and the audit of every recorded install. `provenanceOf(source)` reads the version
 * from the skill's SKILL.md front matter and the commit of the git checkout the skill comes from, by reading `.git`
 * files only (HEAD, the loose ref, packed-refs and the `commondir` of a worktree), so no program is started; a value
 * that cannot be read is null. `audit` walks the record of installs.json and compares each recorded path with its
 * recorded hash: `ok`, `modified` (the content or the link target changed), `missing` (the path is gone), plus
 * `unknown` for a skill folder beside a recorded one that the record does not name (installed by hand or by another
 * tool). Only modified and missing are problems; unknown is reported for the person to judge.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from './frontmatter.mjs'
import { hashPath, readRecord } from './installer.mjs'
import { display, homeDir } from './paths.mjs'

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

export function commitOf(source) {
  const gitDir = gitDirOf(source)
  if (!gitDir) return null
  const head = readText(path.join(gitDir, 'HEAD'))?.trim()
  if (!head) return null
  if (/^[0-9a-f]{40,64}$/.test(head)) return head
  const ref = head.match(/^ref:\s*(refs\/[^\s]+)$/)?.[1]
  if (!ref || ref.split('/').includes('..')) return null
  const common = readText(path.join(gitDir, 'commondir'))?.trim()
  const dirs = [gitDir, ...(common ? [path.resolve(gitDir, common)] : [])]
  for (const dir of dirs) {
    const loose = readText(path.join(dir, ...ref.split('/')))?.trim()
    if (loose && /^[0-9a-f]{40,64}$/.test(loose)) return loose
  }
  for (const dir of dirs) {
    for (const line of (readText(path.join(dir, 'packed-refs')) ?? '').split('\n')) {
      const [sha, name] = line.trim().split(' ')
      if (name === ref && /^[0-9a-f]{40,64}$/.test(sha)) return sha
    }
  }
  return null
}

export const provenanceOf = (source) =>
  source ? { version: versionOf(source), commit: commitOf(source) } : { version: null, commit: null }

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
      commit: e.commit ?? null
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
      ? ` · ${i.source}${i.version ? ` ${i.version}` : ''}${i.commit ? ` @${i.commit.slice(0, 12)}` : ''}`
      : ''
    return `${mark[i.state]} ${i.skill} ${say(`audit.${i.state}`)} ${i.path}${from}`
  })
  if (!report.items.length) lines.push(say('audit.none'))
  lines.push(say('audit.total', report))
  return lines.join('\n')
}
