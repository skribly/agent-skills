/*
 * agent-files: generates the per-agent files of a repository from its AGENTS.md, the single source of instructions.
 * By default it writes one file, CLAUDE.md (exactly the line @AGENTS.md; Claude Code does not read AGENTS.md by
 * itself) and a pointer only for an agent that does not read AGENTS.md either (GitHub Copilot; on request with
 * --agents: GEMINI.md, the Amazon Q and Trae rule files, a Continue rule that always applies, the `read:` line of
 * .aider.conf.yml). Locations come from INSTRUCTION_FILES and planTarget in adapters.mjs, never from this file.
 * Project skill folders (.claude/skills and the shared .agents/skills; the own folders of Kiro, Cline, Continue and
 * Trae only when --agents names them) are copied only when --skills names some, and
 * a .mcp.json is never written (an empty server list configures nothing); skills are installed once per person with
 * `agent-skills install`. Pointer text files start with a "Generated from AGENTS.md" comment; CLAUDE.md, JSON and skill
 * folders carry no marker, so what was generated is recorded in .skribly/agent-files.json (a flag per skill folder, a
 * hash for CLAUDE.md so a later hand edit is told apart from a stale generated file). The lock is written only when
 * something besides CLAUDE.md needs recording (a skill selection, an agent choice, a folder); CLAUDE.md alone is
 * compared directly. A CLAUDE.md that already holds exactly what would be written is taken over, and one written by an
 * older version with the marker is regenerated. A second run changes nothing, a file a person wrote is kept and
 * reported unless --force is given, and --check reports a missing or differing generated file without writing.
 * Older versions wrote more (all skill folders, a Cursor rule, GEMINI.md, an empty .mcp.json, the lock): such an item
 * that the lock records, or that carries the marker, and that the plan no longer wants is reported as extra, and
 * --check fails over it until `--prune` removes exactly those items and then the lock; a hand-written file is never
 * recorded, so it is never removed. Paths are built as forward-slash strings.
 * Containment: every target is the real repository root plus a relative path, and before anything is written, copied,
 * renamed or removed the path is walked from the root. A folder on the way that is a symbolic link (a junction on
 * Windows too) is followed and allowed only when it resolves inside the real root; a link that leaves the root, a link
 * as the last segment (except the CLAUDE.md import link to AGENTS.md), an absolute path or a `..` segment refuses that
 * item (nothing changes for it), writing and pruning alike. The lock file is never proof of ownership: an entry that
 * fails the same test is ignored and reported. A skill selection comes from --skills, then the lock, then none.
 * `doctor` asks per agent whether the repository is configured for it.
 */
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { AGENTS, INSTRUCTION_AGENTS, INSTRUCTION_FILES, planTarget } from './adapters.mjs'
import { copyDir, JUNK, removePath } from './installer.mjs'
import { text } from './lang.mjs'
import { REPO } from './paths.mjs'
import { loadSkills } from './skills.mjs'

export const COMMAND = 'agent-skills agent-files'
export const MARKER_TEXT = `Generated from AGENTS.md by ${COMMAND}`
export const SOURCE_FILE = 'AGENTS.md'
export const LOCK_FILE = '.skribly/agent-files.json'
export const MCP_FILE = '.mcp.json'
const MCP_EMPTY = `${JSON.stringify({ mcpServers: {} }, null, 2)}\n`
const MARKER_LINE = `<!-- ${MARKER_TEXT}. Do not edit; run \`${COMMAND}\` to update. -->`
const MARKER_WINDOW = 8
const BACKUP_SUFFIX = '.bak-agent-skills'
const LOCKED_POINTERS = new Set(
  Object.values(INSTRUCTION_FILES)
    .filter((spec) => spec.file && spec.marker === false)
    .map((spec) => spec.file)
)

export const relPosix = (root, p, lib = path) => lib.relative(root, p).split(lib.sep).join('/') || '.'

const abs = (root, rel) => path.join(root, ...rel.split('/'))

export const realRoot = (root) => realpathSync(path.resolve(root))

const inside = (real, p) => {
  const rel = path.relative(real, p)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export function containmentProblem(real, rel, { finalLinkOk = false } = {}) {
  if (typeof rel !== 'string' || rel === '' || rel.includes('\0')) return 'the path is empty or malformed'
  if (path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return 'the path is absolute'
  if (rel.includes('\\')) return 'the path contains a backslash'
  const parts = rel.split('/').filter((part) => part !== '' && part !== '.')
  if (parts.includes('..')) return 'the path climbs out of the repository with ".."'
  if (!parts.length) return 'the path is empty or malformed'
  let current = real
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i])
    const st = lstat(current)
    if (!st) return null
    const label = parts.slice(0, i + 1).join('/')
    if (st.isSymbolicLink()) {
      if (i === parts.length - 1) return finalLinkOk ? null : `${label} is a symbolic link`
      let resolved
      try {
        resolved = realpathSync(current)
      } catch {
        return `${label} cannot be resolved`
      }
      if (!inside(real, resolved)) return `${label} is a symbolic link that resolves outside the repository`
      current = resolved
    }
  }
  return null
}

const normalize = (text) => text.replace(/\r\n/g, '\n')
const sha = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`
const lstat = (p) => {
  try {
    return lstatSync(p)
  } catch {
    return null
  }
}

export function treeHash(dir) {
  const hash = createHash('sha256')
  const walk = (current, rel) => {
    for (const name of readdirSync(current).sort()) {
      if (JUNK.test(name)) continue
      const full = path.join(current, name)
      const st = lstatSync(full)
      if (st.isDirectory()) walk(full, `${rel}${name}/`)
      else if (st.isFile()) {
        const bytes = readFileSync(full)
        hash.update(`${rel}${name}\0`)
        hash.update(bytes.includes(0) ? bytes : Buffer.from(normalize(bytes.toString('utf8'))))
      }
    }
  }
  walk(dir, '')
  return `sha256:${hash.digest('hex')}`
}

export const hasMarker = (text) =>
  normalize(text)
    .split('\n')
    .slice(0, MARKER_WINDOW)
    .some((line) => line.includes(MARKER_TEXT))

export function pointerContent(agent) {
  const spec = INSTRUCTION_FILES[agent]
  if (!spec?.file) return null
  if (spec.style === 'import')
    return spec.marker === false ? `${spec.importLine}\n` : `${MARKER_LINE}\n${spec.importLine}\n`
  const up = '../'.repeat(spec.file.split('/').length - 1)
  const follow = `Follow the project instructions in [AGENTS.md](${up}AGENTS.md); it is the single source of instructions for this repository.`
  if (spec.style === 'link') return `${MARKER_LINE}\n${follow}\n`
  if (spec.style === 'rule')
    return `---\nname: AGENTS.md\ndescription: The project instructions of this repository\nalwaysApply: true\n---\n\n${MARKER_LINE}\n${follow}\n`
  if (spec.style === 'read')
    return `# ${MARKER_TEXT}. Do not edit; run \`${COMMAND}\` to update.\n# Aider loads AGENTS.md read-only on every start: the project instructions of this repository.\nread: AGENTS.md\n`
  throw new Error(`unknown instruction style ${spec.style} for ${agent}`)
}

export function readLock(root, real = realRoot(root)) {
  const empty = { skills: [], agents: [], files: {}, ignored: [], unsafe: null }
  const unsafe = containmentProblem(real, LOCK_FILE)
  if (unsafe) return { ...empty, unsafe }
  try {
    const data = JSON.parse(readFileSync(abs(real, LOCK_FILE), 'utf8'))
    const recorded = data.files && typeof data.files === 'object' && !Array.isArray(data.files) ? data.files : {}
    const files = {}
    const ignored = []
    for (const [rel, value] of Object.entries(recorded)) {
      const reason = containmentProblem(real, rel, { finalLinkOk: LOCKED_POINTERS.has(rel) })
      if (reason) ignored.push({ rel, reason })
      else files[rel] = value
    }
    const skills = Array.isArray(data.skills) ? data.skills : data.skills === 'all' && data.version === 2 ? 'all' : []
    return {
      skills,
      agents: Array.isArray(data.agents) ? data.agents : [],
      files,
      ignored,
      unsafe: null
    }
  } catch {
    return empty
  }
}

const serializeLock = (lock) =>
  `${JSON.stringify({ version: 2, generator: COMMAND, skills: lock.skills, ...(lock.agents.length ? { agents: lock.agents } : {}), files: Object.fromEntries(Object.entries(lock.files).sort(([a], [b]) => a.localeCompare(b))) }, null, 2)}\n`

export function planItems({ root, repo = REPO, names = [], agents = [], env = process.env }) {
  const items = new Map()
  const add = (item) => {
    const existing = items.get(item.rel)
    if (existing) item.agents.forEach((a) => existing.agents.add(a))
    else items.set(item.rel, { ...item, agents: new Set(item.agents) })
  }
  for (const agent of INSTRUCTION_AGENTS) {
    const content = pointerContent(agent)
    const spec = INSTRUCTION_FILES[agent]
    if (!content || (spec.optIn && !agents.includes(agent))) continue
    const marked = spec.marker !== false
    add({
      rel: spec.file,
      kind: 'text',
      agents: [agent],
      content,
      desired: sha(content),
      marked,
      ...(marked ? {} : { legacy: sha(`${MARKER_LINE}\n${spec.importLine}\n`) })
    })
  }
  const all = loadSkills(repo)
  const selected = names === 'all' ? all : all.filter((s) => names.includes(s.name))
  const unknown = names === 'all' ? [] : names.filter((n) => !all.some((s) => s.name === n))
  if (unknown.length) throw new Error(`unknown skill ${unknown.join(', ')} (see: agent-skills list)`)
  for (const agent of INSTRUCTION_AGENTS) {
    if (INSTRUCTION_FILES[agent].skills === 'own' && !agents.includes(agent)) continue
    for (const skill of selected) {
      if (!skill.targets.includes(agent)) continue
      for (const op of planTarget(agent, skill, { scope: 'project', root, env, format: 'skills' }).ops) {
        if (op.kind === 'dir')
          add({
            rel: relPosix(root, op.path),
            kind: 'dir',
            agents: [agent],
            source: skill.dir,
            skill: skill.name,
            desired: treeHash(skill.dir)
          })
      }
    }
  }
  return [...items.values()].map((item) => ({ ...item, agents: [...item.agents] }))
}

const sameFile = (a, b) => {
  try {
    return realpathSync(a) === realpathSync(b)
  } catch {
    return false
  }
}

export function inspect(root, items, lock, real = realRoot(root)) {
  return items.map((item) => {
    const file = abs(real, item.rel)
    const st = lstat(file)
    const importLink =
      Boolean(st) &&
      item.kind === 'text' &&
      st.isSymbolicLink() &&
      INSTRUCTION_FILES[item.agents[0]]?.style === 'import' &&
      sameFile(file, abs(real, SOURCE_FILE))
    const problem = containmentProblem(real, item.rel, { finalLinkOk: importLink })
    if (problem) return { ...item, state: 'refused', problem }
    if (!st) return { ...item, state: 'missing' }
    if (importLink) return { ...item, state: 'ok', current: item.desired, link: true }
    if (item.kind === 'dir') {
      if (!st.isDirectory()) return { ...item, state: 'hand' }
      const current = treeHash(file)
      if (current === item.desired) return { ...item, state: 'ok', current }
      return { ...item, state: lock.files[item.rel] ? 'stale' : 'hand', current }
    }
    if (!st.isFile()) return { ...item, state: 'hand' }
    const text = normalize(readFileSync(file, 'utf8'))
    const current = sha(text)
    if (current === item.desired) return { ...item, state: 'ok', current }
    if (item.kind === 'text' && item.marked === false) {
      const recorded = lock.files[item.rel]
      if (current === item.legacy || recorded === current) return { ...item, state: 'stale', current }
      return { ...item, state: 'hand', edited: typeof recorded === 'string', current }
    }
    if (item.kind === 'text') return { ...item, state: hasMarker(text) ? 'stale' : 'hand', current }
    return { ...item, state: 'hand', current }
  })
}

export function resolveSkills(value, lock) {
  if (value === undefined || value === true) return lock.skills
  if (value === 'none') return []
  const list = String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return list.includes('all') ? 'all' : list
}

function requireSource(root, say) {
  if (!existsSync(abs(root, SOURCE_FILE))) throw new Error(say('gen.sourceNotFound', { file: SOURCE_FILE, root }))
}

const labelOf = (item) => `${item.rel} (${item.agents.join(', ')})`

function decide(item, { check, force, real, say }) {
  const label = labelOf(item)
  if (item.state === 'refused')
    return { sym: '#', text: say('gen.refused', { label, problem: item.problem }), refused: true }
  if (item.state === 'ok') return { sym: '=', text: say('gen.upToDate', { label }) }
  if (check) {
    const why = {
      missing: say('gen.missing'),
      stale: say('gen.differs'),
      hand: item.edited
        ? say('gen.differsEdited')
        : item.marked === false
          ? say('gen.differs')
          : say('gen.notGenerated', { marker: MARKER_TEXT })
    }[item.state]
    return { sym: 'x', text: `${label} ${why}` }
  }
  if (item.state === 'hand' && !force)
    return { sym: '!', text: say(item.edited ? 'gen.keptEdited' : 'gen.keptHand', { label }) }
  if (item.state === 'hand') {
    const problem = containmentProblem(real, `${item.rel}${BACKUP_SUFFIX}`)
    if (problem)
      return {
        sym: '#',
        text: say('gen.backupUnsafe', { label, path: `${item.rel}${BACKUP_SUFFIX}`, problem }),
        refused: true
      }
  }
  const saved = item.state === 'hand' ? say('gen.replaced', { path: `${item.rel}${BACKUP_SUFFIX}` }) : ''
  return { sym: item.state === 'missing' ? '+' : '~', text: `${labelOf(item)}${saved}`, write: true }
}

function applyItem(real, item) {
  const file = abs(real, item.rel)
  const problems = [item.rel, ...(item.state === 'hand' ? [`${item.rel}${BACKUP_SUFFIX}`] : [])]
    .map((rel) => containmentProblem(real, rel))
    .filter(Boolean)
  if (problems.length) throw new Error(`refusing to change ${item.rel}: ${problems[0]}`)
  if (item.state === 'hand') {
    removePath(`${file}${BACKUP_SUFFIX}`)
    renameSync(file, `${file}${BACKUP_SUFFIX}`)
  } else if (item.state === 'stale') {
    removePath(file)
  }
  mkdirSync(path.dirname(file), { recursive: true })
  if (item.kind === 'dir') copyDir(item.source, file)
  else writeFileSync(file, item.content)
}

function summarize(group, say) {
  const count = (sym) => group.records.filter((r) => r.sym === sym).length
  const agents = [...new Set(group.records.flatMap((r) => r.item.agents))].join(', ')
  const parts = [
    [count('+'), 'gen.added'],
    [count('~'), 'gen.updated'],
    [count('='), 'gen.upToDateCount'],
    [count('!'), 'gen.keptCount'],
    [count('#'), 'gen.refusedCount'],
    [count('x'), 'gen.notInOrder']
  ]
    .filter(([n]) => n)
    .map(([n, key]) => say(key, { count: n }))
  const sym = count('#') ? '#' : count('x') ? 'x' : count('!') ? '!' : count('+') ? '+' : count('~') ? '~' : '='
  return [
    say('gen.skillGroup', { sym, dir: group.dir, count: group.records.length, parts: parts.join(', '), agents }),
    ...group.records.filter((r) => '!x#'.includes(r.sym)).map((r) => `${r.sym} ${r.text}`)
  ]
}

export function resolveAgents(value, lock, say = text('en')) {
  if (value === undefined || value === true) return lock.agents
  if (value === 'none') return []
  const list = String(value)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const optional = INSTRUCTION_AGENTS.filter(
    (id) => INSTRUCTION_FILES[id].optIn || INSTRUCTION_FILES[id].skills === 'own'
  )
  const bad = list.filter((id) => !optional.includes(id))
  if (bad.length) throw new Error(say('gen.agentsTakes', { list: optional.join(', '), bad: bad.join(', ') }))
  return list
}

export function findExtras(real, lock, planned) {
  const extras = []
  for (const [rel, recorded] of Object.entries(lock.files)) {
    if (planned.has(rel)) continue
    extras.push({ rel, kind: recorded === true ? 'dir' : rel === MCP_FILE ? 'json' : 'text', recorded })
  }
  for (const spec of Object.values(INSTRUCTION_FILES)) {
    for (const rel of [spec.file, spec.legacyFile]) {
      if (!rel || planned.has(rel) || extras.some((x) => x.rel === rel)) continue
      const file = abs(real, rel)
      const st = lstat(file)
      if (st?.isFile() && hasMarker(readFileSync(file, 'utf8'))) extras.push({ rel, kind: 'text', recorded: null })
    }
  }
  return extras.sort((x, y) => x.rel.localeCompare(y.rel))
}

function pruneDecision(real, extra, say) {
  const at = { path: extra.rel, label: extra.rel, lock: LOCK_FILE }
  const problem = containmentProblem(real, extra.rel)
  if (problem) return { sym: '#', text: say('gen.refused', { ...at, problem }), refused: true }
  const st = lstat(abs(real, extra.rel))
  if (!st) return { sym: '-', text: say('gen.alreadyGone', at), remove: false }
  if (extra.kind === 'dir')
    return st.isDirectory()
      ? { sym: '-', text: say('gen.recordedFolder', at), remove: true }
      : { sym: '!', text: say('gen.notFolder', at) }
  if (!st.isFile()) return { sym: '!', text: say('gen.notFile', at) }
  const text = normalize(readFileSync(abs(real, extra.rel), 'utf8'))
  const current = sha(text)
  const generated =
    extra.kind === 'json'
      ? current === extra.recorded || current === sha(MCP_EMPTY)
      : hasMarker(text) || (extra.recorded !== null && current === extra.recorded)
  return generated ? { sym: '-', text: extra.rel, remove: true } : { sym: '!', text: say('gen.changedKept', at) }
}

export function generate({
  project,
  repo = REPO,
  skills,
  agents,
  check = false,
  force = false,
  prune = false,
  dryRun = false,
  env = process.env,
  say = text('en')
} = {}) {
  const root = path.resolve(project || process.cwd())
  if (!existsSync(root)) throw new Error(say('gen.noProject', { root }))
  requireSource(root, say)
  const real = realRoot(root)
  const lock = readLock(root, real)
  const names = resolveSkills(skills, lock)
  const pointers = resolveAgents(agents, lock, say)
  const items = inspect(root, planItems({ root, repo, names, agents: pointers, env }), lock, real)
  const next = { skills: names, agents: pointers, files: { ...lock.files } }
  const lines = []
  const groups = new Map()
  const counts = { changed: 0, kept: 0, failed: 0, refused: 0, removed: 0, extra: 0 }
  if (lock.unsafe) {
    counts.refused++
    lines.push(say('gen.lockIgnored', { lock: LOCK_FILE, problem: lock.unsafe }))
  }
  for (const entry of lock.ignored) {
    counts.refused++
    lines.push(say('gen.lockEntryIgnored', { lock: LOCK_FILE, path: entry.rel, reason: entry.reason }))
  }

  for (const item of items) {
    const record = { item, ...decide(item, { check, force, real, say }) }
    if (record.sym === '+' || record.sym === '~') counts.changed++
    if (record.sym === '!') counts.kept++
    if (record.sym === 'x') counts.failed++
    if (record.refused) counts.refused++
    if (record.write && !check && !dryRun) applyItem(real, item)
    const locked = item.kind !== 'text' || item.marked === false
    if (item.link) delete next.files[item.rel]
    else if (locked && (record.sym === '=' ? item.state === 'ok' : record.write))
      next.files[item.rel] = item.kind === 'dir' ? true : sha(item.content)
    if (item.kind === 'dir') {
      const dir = path.posix.dirname(item.rel)
      if (!groups.has(dir)) groups.set(dir, { dir, records: [] })
      groups.get(dir).records.push(record)
    } else {
      lines.push(`${record.sym} ${record.text}`)
    }
  }
  for (const group of groups.values()) lines.push(...summarize(group, say))
  lines.push(
    say('gen.direct', {
      agents: INSTRUCTION_AGENTS.filter((a) => !INSTRUCTION_FILES[a].file)
        .map((a) => AGENTS[a].label)
        .join(', '),
      file: SOURCE_FILE
    })
  )

  const planned = new Set(items.map((i) => i.rel))
  const extras = lock.unsafe ? [] : findExtras(real, lock, planned)
  const folders = new Map()
  const note = (extra, sym, text) => {
    if (extra.kind !== 'dir') return lines.push(`${sym} ${text}`)
    const dir = path.posix.dirname(extra.rel)
    const group = folders.get(dir) ?? { sym, texts: [], count: 0 }
    group.count++
    if (!'-=x'.includes(sym)) group.texts.push(`${sym} ${text}`)
    if (!'-=x'.includes(group.sym) || sym === '#') group.sym = group.sym === '#' ? '#' : sym
    folders.set(dir, group)
  }
  for (const extra of extras) {
    const verdict = pruneDecision(real, extra, say)
    if (verdict.refused) {
      counts.refused++
      note(extra, verdict.sym, verdict.text)
    } else if (check) {
      counts.failed++
      counts.extra++
      note(extra, 'x', say('gen.extraCheck', { path: extra.rel }))
    } else if (!prune) {
      counts.kept++
      counts.extra++
      note(extra, '!', say('gen.extraKept', { path: extra.rel }))
    } else if (verdict.sym === '-') {
      if (verdict.remove && !dryRun) removePath(abs(real, extra.rel))
      counts.removed++
      counts.changed++
      delete next.files[extra.rel]
      note(extra, '-', `${verdict.text}${say(dryRun ? 'gen.wouldRemove' : 'gen.removed')}`)
    } else {
      counts.kept++
      note(extra, '!', verdict.text)
    }
  }
  for (const [dir, group] of folders) {
    const what = check
      ? 'gen.foldersExtra'
      : prune
        ? dryRun
          ? 'gen.foldersWould'
          : 'gen.foldersRemoved'
        : 'gen.foldersKept'
    lines.push(say(what, { sym: group.sym, dir, count: group.count }))
    lines.push(...group.texts)
  }

  const needed =
    next.skills === 'all' ||
    next.skills.length > 0 ||
    next.agents.length > 0 ||
    Object.keys(next.files).some((rel) => rel !== 'CLAUDE.md')
  const lockPath = abs(real, LOCK_FILE)
  if (!check && !lock.unsafe) {
    const before = existsSync(lockPath) ? normalize(readFileSync(lockPath, 'utf8')) : null
    if (needed) {
      const text = serializeLock(next)
      if (before !== text) {
        counts.changed++
        lines.push(say('gen.lockWritten', { sym: before === null ? '+' : '~', lock: LOCK_FILE }))
        if (!dryRun) {
          const problem = containmentProblem(real, LOCK_FILE)
          if (problem) throw new Error(`refusing to write ${LOCK_FILE}: ${problem}`)
          mkdirSync(path.dirname(lockPath), { recursive: true })
          writeFileSync(lockPath, text)
        }
      }
    } else if (before !== null) {
      if (prune) {
        counts.removed++
        counts.changed++
        lines.push(say(dryRun ? 'gen.lockWouldRemove' : 'gen.lockRemoved', { lock: LOCK_FILE }))
        if (!dryRun) {
          removePath(lockPath)
          try {
            rmdirSync(path.dirname(lockPath))
          } catch {}
        }
      } else {
        counts.kept++
        counts.extra++
        lines.push(say('gen.lockExtra', { lock: LOCK_FILE }))
      }
    }
  } else if (check && !lock.unsafe && !needed && existsSync(lockPath)) {
    counts.failed++
    counts.extra++
    lines.push(say('gen.lockExtraCheck', { lock: LOCK_FILE }))
  }
  return { lines, ...counts, items, root }
}

export function agentFilesStatus(project, { repo = REPO, env = process.env, say = text('en') } = {}) {
  const root = path.resolve(project || process.cwd())
  const hasSource = existsSync(abs(root, SOURCE_FILE))
  const real = existsSync(root) ? realRoot(root) : null
  const lock = real ? readLock(root, real) : { skills: [], agents: [], files: {}, ignored: [], unsafe: null }
  const items =
    hasSource && real
      ? inspect(root, planItems({ root, repo, names: lock.skills, agents: lock.agents, env }), lock, real)
      : []
  const agents = INSTRUCTION_AGENTS.map((id) => {
    const reasons = []
    if (!hasSource) reasons.push(say('files.sourceMissing', { file: SOURCE_FILE }))
    const spec = INSTRUCTION_FILES[id]
    if (hasSource && spec.optIn && !lock.agents.includes(id)) reasons.push(say('files.optIn', { file: spec.file, id }))
    const own = items.filter((i) => i.agents.includes(id))
    for (const i of own.filter((x) => x.kind !== 'dir' && x.state !== 'ok'))
      reasons.push(
        say(
          `files.${i.state === 'missing' ? 'missing' : i.state === 'stale' ? 'stale' : i.state === 'refused' ? 'refused' : 'notGenerated'}`,
          { file: i.rel }
        )
      )
    const dirs = own.filter((x) => x.kind === 'dir')
    const refused = dirs.filter((x) => x.state === 'refused')
    if (refused.length)
      reasons.push(say('files.dirsRefused', { count: refused.length, dir: path.posix.dirname(refused[0].rel) }))
    const bad = dirs.filter((x) => x.state !== 'ok' && x.state !== 'refused')
    if (bad.length)
      reasons.push(say('files.dirsBad', { bad: bad.length, count: dirs.length, dir: path.posix.dirname(bad[0].rel) }))
    return { id, label: AGENTS[id].label, file: INSTRUCTION_FILES[id].file, configured: reasons.length === 0, reasons }
  })
  return { project: root, hasSource, agents, command: COMMAND }
}
