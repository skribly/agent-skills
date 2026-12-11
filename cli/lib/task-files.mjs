/*
 * Task file format validator for agent-skills (W4-A-T26, D67): validates task folders
 * under `.skribly/tasks/<KEY>/` (and legacy `.tasks/<id>/` for one train) against the
 * Skribly M0 task file format specification (TASK.md front matter and STATE.md size limit).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const CANONICAL_TASKS_DIR = '.skribly/tasks'
export const LEGACY_TASKS_DIR = '.tasks'
export const MAX_STATE_BYTES = 64 * 1024

const KEY_PATTERN = /^(?:[A-Z][A-Z0-9]{1,9}-\d{1,7}|[a-z0-9][a-z0-9-]{0,63})$/
const VALID_SOURCES = new Set(['skribly-tracker', 'github', 'gitlab', 'jira', 'linear', 'local'])
const LEGACY_RESERVED_FILES = new Set(['workflow.md', 'learned.md'])

export function parseFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  if (!match) return { ok: false, error: 'Missing YAML front matter block delimited by ---.' }
  const data = {}
  let currentListKey = null

  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (currentListKey && /^\s+-\s+(.+)$/.test(line)) {
      const item = /^\s+-\s+(.+)$/.exec(line)[1].trim().replace(/^["']|["']$/g, '')
      data[currentListKey].push(item)
      continue
    }
    currentListKey = null
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!kv) continue
    const [, key, rawVal] = kv
    const trimmed = rawVal.trim()
    if (trimmed === '') {
      data[key] = []
      currentListKey = key
    } else if (/^\d+$/.test(trimmed)) {
      data[key] = Number(trimmed)
    } else {
      data[key] = trimmed.replace(/^["']|["']$/g, '')
    }
  }
  return { ok: true, data }
}

export function validateTaskFolder(folderPath) {
  const errors = []
  const taskPath = join(folderPath, 'TASK.md')
  if (!existsSync(taskPath)) {
    errors.push('Missing required TASK.md file.')
    return { ok: false, errors, frontmatter: null }
  }

  const raw = readFileSync(taskPath, 'utf8')
  const parsed = parseFrontmatter(raw)
  if (!parsed.ok) {
    errors.push(parsed.error)
    return { ok: false, errors, frontmatter: null }
  }

  const fm = parsed.data
  if (fm.format !== undefined && fm.format !== 1) {
    errors.push(`Unsupported format version: ${String(fm.format)} (expected 1).`)
  }
  if (typeof fm.key !== 'string' || !KEY_PATTERN.test(fm.key)) {
    errors.push(`Invalid or missing key: ${String(fm.key ?? '')}.`)
  }
  if (typeof fm.title !== 'string' || fm.title.length < 1 || fm.title.length > 200) {
    errors.push('Missing or invalid title (must be 1 to 200 characters).')
  }
  if (fm.source !== undefined && !VALID_SOURCES.has(String(fm.source))) {
    errors.push(`Invalid source: ${String(fm.source)}.`)
  }
  if (fm.url !== undefined && !/^https?:\/\//.test(String(fm.url))) {
    errors.push(`Invalid url: ${String(fm.url)}.`)
  }

  const statePath = join(folderPath, 'STATE.md')
  if (existsSync(statePath)) {
    const size = statSync(statePath).size
    if (size > MAX_STATE_BYTES) {
      errors.push(`STATE.md exceeds ${MAX_STATE_BYTES} bytes (${size} bytes).`)
    }
  }

  return { ok: errors.length === 0, errors, frontmatter: fm }
}

export function validateTasksRoot(projectDir) {
  const root = resolve(projectDir)
  const canonical = join(root, CANONICAL_TASKS_DIR)
  const legacy = join(root, LEGACY_TASKS_DIR)
  const results = []
  const warnings = []

  const scan = (baseDir, isLegacy) => {
    if (!existsSync(baseDir)) return
    for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (isLegacy && LEGACY_RESERVED_FILES.has(entry.name)) continue
      const full = join(baseDir, entry.name)
      const check = validateTaskFolder(full)
      results.push({ key: entry.name, dir: full, legacy: isLegacy, ...check })
      if (isLegacy) {
        warnings.push(`Legacy task folder ${entry.name} under .tasks/; migrate to .skribly/tasks/${entry.name}/ (D67).`)
      }
    }
  }

  scan(canonical, false)
  scan(legacy, true)

  return {
    ok: results.every((r) => r.ok),
    tasks: results,
    warnings
  }
}
