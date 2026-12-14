/*
 * skills-lock.json in a project, in the format of the `skills` CLI (github.com/vercel-labs/skills, MIT, lock version
 * 2): `{ "version": 2, "skills": { "<name>": { source, sourceType, skillPath, computedHash, via } } }`, skills sorted
 * by name, two-space JSON and a final newline. `computedHash` is that CLI's documented content hash of the installed
 * folder: every file except metadata.json and the .git, __pycache__ and __pypackages__ folders, symbolic links
 * followed only inside the folder, paths with `/`, CRLF turned into LF in files without a NUL byte, files sorted by
 * the UTF-8 bytes of their paths, and for each `path NUL length NUL content` fed into one SHA-256 (lowercase hex).
 * `install --scope project` and `init` add or refresh the entries of the skills they install (marked `via:
 * "agent-skills"`), `uninstall` removes only those entries (and the file once it is empty), and entries another
 * tool wrote are kept untouched.
 * `lockStatus` compares each entry with every project copy of the skill (.agents/skills first, then the folders of
 * the agents with their own); `doctor` reports a modified or missing skill and `agent-skills lock --check` exits 1
 * over one (CI). A lock that is not valid JSON is reported, never overwritten. A lock that is a symbolic link is
 * refused as well, so a link committed to a repository never makes install, init or uninstall write or remove a file
 * outside the project.
 */

import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'

export const LOCK_FILE = 'skills-lock.json'
export const LOCK_VERSION = 2
export const VIA = 'agent-skills'
export const PROJECT_SKILL_DIRS = [
  '.agents/skills',
  '.claude/skills',
  '.kiro/skills',
  '.cline/skills',
  '.continue/skills',
  '.trae/skills'
]

const EXCLUDE_FILES = new Set(['metadata.json'])
const EXCLUDE_DIRS = new Set(['.git', '__pycache__', '__pypackages__'])

const normalize = (buf) => {
  if (buf.includes(0) || !buf.includes('\r\n')) return buf
  return Buffer.from(buf.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')
}

export function hashFiles(files) {
  const entries = files.map((f) => ({
    path: Buffer.from(f.path.split('\\').join('/'), 'utf8'),
    content: normalize(Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, 'utf8'))
  }))
  entries.sort((a, b) => Buffer.compare(a.path, b.path))
  const hash = createHash('sha256')
  for (const e of entries) {
    hash.update(e.path)
    hash.update('\0')
    hash.update(String(e.content.length))
    hash.update('\0')
    hash.update(e.content)
  }
  return hash.digest('hex')
}

export function collectFiles(dir) {
  const root = realpathSync(dir)
  const out = []
  const walk = (current, prefix, ancestors) => {
    const real = realpathSync(current)
    if (ancestors.has(real)) return
    const branch = new Set(ancestors).add(real)
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      let isDir = entry.isDirectory()
      if (entry.isSymbolicLink()) {
        let target
        try {
          target = realpathSync(full)
        } catch {
          continue
        }
        if (target !== root && !target.startsWith(root + path.sep)) continue
        isDir = statSync(target).isDirectory()
      } else if (!isDir && !entry.isFile()) continue
      if (isDir ? EXCLUDE_DIRS.has(entry.name) : EXCLUDE_FILES.has(entry.name)) continue
      if (isDir) walk(full, `${prefix}${entry.name}/`, branch)
      else out.push({ path: `${prefix}${entry.name}`, content: readFileSync(full) })
    }
  }
  walk(dir, '', new Set())
  return out
}

export const folderHash = (dir) => hashFiles(collectFiles(dir))

export function readLock(root) {
  const file = path.join(root, LOCK_FILE)
  if (!existsSync(file)) return { exists: false, lock: { version: LOCK_VERSION, skills: {} } }
  let data
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return { exists: true, error: `${LOCK_FILE} is not valid JSON (${error.message})` }
  }
  if (!data || typeof data !== 'object' || typeof data.skills !== 'object' || data.skills === null)
    return { exists: true, error: `${LOCK_FILE} has no "skills" object` }
  if (data.version !== LOCK_VERSION) return { exists: true, error: `${LOCK_FILE} has version ${data.version}, not 2` }
  return { exists: true, lock: data }
}

export const serializeLock = (lock) => {
  const skills = Object.fromEntries(
    Object.keys(lock.skills)
      .sort()
      .map((k) => [k, lock.skills[k]])
  )
  return `${JSON.stringify({ version: LOCK_VERSION, skills }, null, 2)}\n`
}

export function updateLock(root, { set = {}, remove = [] } = {}) {
  if (lstatSync(path.join(root, LOCK_FILE), { throwIfNoEntry: false })?.isSymbolicLink())
    return { written: false, error: `${LOCK_FILE} is a symbolic link; refused, nothing was changed` }
  const read = readLock(root)
  if (read.error) return { written: false, error: read.error }
  const lock = { version: LOCK_VERSION, skills: { ...read.lock.skills } }
  for (const [name, entry] of Object.entries(set)) lock.skills[name] = entry
  for (const name of remove) if (lock.skills[name]?.via === VIA) delete lock.skills[name]
  const content = serializeLock(lock)
  const file = path.join(root, LOCK_FILE)
  if (!Object.keys(lock.skills).length) {
    if (!read.exists) return { written: false }
    unlinkSync(file)
    return { written: true, removed: true }
  }
  if (read.exists && readFileSync(file, 'utf8') === content) return { written: false }
  writeFileSync(file, content)
  return { written: true }
}

export function lockEntry(name, dir, source) {
  return {
    source: source.source,
    ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {}),
    sourceType: source.sourceType,
    ...(source.skillPath ? { skillPath: source.skillPath } : {}),
    computedHash: folderHash(dir),
    via: VIA
  }
}

const isDir = (p) => {
  try {
    return lstatSync(p).isDirectory() || statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function copiesOf(root, name) {
  return PROJECT_SKILL_DIRS.map((d) => path.join(root, ...d.split('/'), name)).filter(
    (p) => isDir(p) && existsSync(path.join(p, 'SKILL.md'))
  )
}

export function lockStatus(root) {
  const read = readLock(root)
  if (!read.exists) return { exists: false, entries: [] }
  if (read.error) return { exists: true, error: read.error, entries: [] }
  const entries = Object.entries(read.lock.skills).map(([name, entry]) => {
    const copies = copiesOf(root, name)
    if (!copies.length) return { name, state: 'missing', via: entry.via || null, copies: [] }
    const bad = copies.filter((c) => folderHash(c) !== entry.computedHash)
    return {
      name,
      state: bad.length ? 'modified' : 'tracked',
      via: entry.via || null,
      copies: copies.map((c) => path.relative(root, c).split(path.sep).join('/')),
      modified: bad.map((c) => path.relative(root, c).split(path.sep).join('/'))
    }
  })
  return { exists: true, entries }
}
