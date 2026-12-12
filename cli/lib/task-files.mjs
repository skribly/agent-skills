/*
 * Task file format validator for agent-skills (W4-A-T26, D67): validates task folders
 * under `.skribly/tasks/<safeKey>/` (plus legacy `.skryba/tasks/<safeKey>/` and
 * `.tasks/<id>/` for one train) against the v1 Skribly task file format of core's
 * `.docs/reference/task-file-format.md` (`# <KEY> — <title>` heading, `## Opis` /
 * `## Description`, optional `meta.json` with an empty `url` for a local task, a folder named
 * `safeKey(key)`; no length caps; a STATE.md over 64 KiB is only a warning). Folders under the
 * legacy `.tasks/` are the format this skill still writes (`# KEY: title`, `## Description`,
 * `.fetch.json`): they pass with a warning and the v1 rules do not apply to them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

export const CANONICAL_TASKS_DIR = '.skribly/tasks'
export const LEGACY_AGENT_TASKS_DIR = '.skryba/tasks'
export const LEGACY_TASKS_DIR = '.tasks'
export const ADVISED_STATE_BYTES = 64 * 1024

export const SAFE_KEY_PATTERN = /^(?!.*\.\.)[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,78}[A-Za-z0-9_])?$/u
const HEADING_RE = /^#\s+([^\s]+)\s+[—–-]\s+(.+)$/u
const DESCRIPTION_RE = /^##\s+(?:Opis|Description)\s*$/mu
const LEGACY_RESERVED_ENTRIES = new Set(['workflow.md', 'learned.md', 'specs'])

export function toSafeKey(key) {
  return (
    String(key)
      .replace(/[^\w.-]+/g, '-')
      .replace(/\.{2,}/g, '.')
      .replace(/^[-.]+/, '')
      .slice(0, 80)
      .replace(/[-.]+$/, '') || 'zadanie'
  )
}

export function parseTaskHeading(markdown) {
  const firstLine = markdown
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!firstLine) return null
  const match = HEADING_RE.exec(firstLine)
  if (!match) return null
  return { key: match[1].trim(), title: match[2].trim() }
}

export function validateTaskFolder(folderPath) {
  const errors = []
  const warnings = []
  const resolved = resolve(folderPath)
  const folderName = basename(resolved)
  if (!SAFE_KEY_PATTERN.test(folderName)) {
    errors.push(`Invalid task folder name (must satisfy safeKey): ${folderName}.`)
  }

  const taskPath = join(resolved, 'TASK.md')
  if (!existsSync(taskPath) || !statSync(taskPath).isFile()) {
    errors.push('Missing required TASK.md file.')
    return { ok: false, errors, warnings, heading: null, meta: null }
  }

  const raw = readFileSync(taskPath, 'utf8')
  const heading = parseTaskHeading(raw)
  if (!heading) {
    errors.push('TASK.md must start with "# <KEY> — <title>".')
  } else {
    const safe = toSafeKey(heading.key)
    if (!SAFE_KEY_PATTERN.test(safe) || heading.key.includes('..')) {
      errors.push(`Invalid key in TASK.md heading: ${heading.key}.`)
    } else if (safe !== folderName) {
      errors.push(`Task folder ${folderName} does not match safeKey of the heading key ${heading.key} (${safe}).`)
    }
    if (!heading.title) {
      errors.push('Invalid title in TASK.md heading (must not be empty).')
    }
  }

  if (!DESCRIPTION_RE.test(raw)) {
    errors.push('TASK.md is missing "## Opis" (or "## Description") section.')
  }

  let meta = null
  const metaPath = join(resolved, 'meta.json')
  if (existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(readFileSync(metaPath, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        errors.push('meta.json must be a JSON object.')
      } else {
        meta = parsed
        if (typeof parsed.key !== 'string' || !parsed.key.trim() || parsed.key.includes('..')) {
          errors.push(`Invalid or missing key in meta.json: ${String(parsed.key ?? '')}.`)
        } else if (heading && parsed.key !== heading.key) {
          errors.push(`meta.json key ${parsed.key} differs from the TASK.md heading key ${heading.key}.`)
        }
        if (typeof parsed.title !== 'string' || !parsed.title.trim()) {
          errors.push('Invalid or missing title in meta.json (must not be empty).')
        }
        if (
          parsed.url !== undefined &&
          (typeof parsed.url !== 'string' || (parsed.url !== '' && !/^https?:\/\//u.test(parsed.url)))
        ) {
          errors.push(`Invalid url in meta.json (http(s) or empty for a local task): ${String(parsed.url)}.`)
        }
      }
    } catch {
      errors.push('meta.json is not valid JSON.')
    }
  }

  const statePath = join(resolved, 'STATE.md')
  if (existsSync(statePath)) {
    const size = statSync(statePath).size
    if (size > ADVISED_STATE_BYTES) {
      warnings.push(`STATE.md of ${folderName} is over the advised ${ADVISED_STATE_BYTES} bytes (${size} bytes).`)
    }
  }

  return { ok: errors.length === 0, errors, warnings, heading, meta }
}

export function validateLegacyTaskFolder(folderPath) {
  const resolved = resolve(folderPath)
  const taskPath = join(resolved, 'TASK.md')
  if (!existsSync(taskPath) || !statSync(taskPath).isFile()) {
    return { ok: false, errors: ['Missing required TASK.md file.'], warnings: [], heading: null, meta: null }
  }
  const raw = readFileSync(taskPath, 'utf8')
  const heading = parseTaskHeading(raw) ?? parseLegacyHeading(raw)
  return { ok: true, errors: [], warnings: [], heading, meta: null }
}

function parseLegacyHeading(markdown) {
  const match = /^#\s+([^\s:]+):\s+(.+)$/mu.exec(markdown)
  return match ? { key: match[1].trim(), title: match[2].trim() } : null
}

export function validateTasksRoot(targetDir) {
  const root = resolve(targetDir)
  if (existsSync(join(root, 'TASK.md'))) {
    const legacy = basename(resolve(root, '..')) === LEGACY_TASKS_DIR
    const check = legacy ? validateLegacyTaskFolder(root) : validateTaskFolder(root)
    return {
      ok: check.ok,
      tasks: [{ key: basename(root), dir: root, legacy, ...check }],
      warnings: [...check.warnings]
    }
  }

  const canonical = join(root, CANONICAL_TASKS_DIR)
  const legacyAgent = join(root, LEGACY_AGENT_TASKS_DIR)
  const legacy = join(root, LEGACY_TASKS_DIR)
  const results = []
  const warnings = []
  const seenKeys = new Set()

  const scan = (baseDir, isLegacy, label) => {
    if (!existsSync(baseDir)) return
    for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (isLegacy && LEGACY_RESERVED_ENTRIES.has(entry.name)) continue
      if (seenKeys.has(entry.name)) continue
      seenKeys.add(entry.name)
      const full = join(baseDir, entry.name)
      const check = label === LEGACY_TASKS_DIR ? validateLegacyTaskFolder(full) : validateTaskFolder(full)
      results.push({ key: entry.name, dir: full, legacy: isLegacy, ...check })
      warnings.push(...check.warnings)
      if (isLegacy) {
        warnings.push(
          label === LEGACY_TASKS_DIR
            ? `Legacy task folder ${entry.name} under .tasks/ (the format this skill still writes); the v1 rules are not applied, and readers accept it for one train (D67).`
            : `Legacy task folder ${entry.name} under ${label}/; migrate to .skribly/tasks/${entry.name}/ (D67).`
        )
      }
    }
  }

  scan(canonical, false, '.skribly/tasks')
  scan(legacyAgent, true, '.skryba/tasks')
  scan(legacy, true, LEGACY_TASKS_DIR)

  return {
    ok: results.every((r) => r.ok),
    tasks: results,
    warnings
  }
}
