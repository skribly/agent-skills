/*
 * The drift check: `agent-skills drift` reads the rules in AGENTS.md (or the files named with --files) and reports
 * where the repository no longer matches them. Two things are checked, both written as inline code: a command of the
 * form `npm run <script>` (also pnpm, yarn and bun, and `npm test` or `npm start`) whose script package.json does not
 * define, and a path (a token with a slash, dot folders such as `.docs/` included, or a file name with a known
 * extension) that does not exist, which is what a renamed or removed folder or file leaves behind. A path with a placeholder (`skills/<name>/`, `cli/*.mjs`) is
 * checked up to the last folder before it. A path also passes when it exists below some folder of the repository
 * (`evals/evals.json` under `skills/<name>/`, a bare `SKILL.md`, a folder name alone such as `reference/`, a class
 * path without its extension such as `tests/TestCase`), so only a name no file of the repository carries is reported.
 * Skipped: fenced code blocks (examples), a paragraph that names another repository (`owner/repo`), a line that says
 * "generated" (an output that may not be committed), a bare dot file such as `.env`, a path that starts with the folder of a sibling repository, a
 * command with `cd`, `-w` or `--workspace` (it runs in another package), a path under a folder that .gitignore lists
 * or that is generated (node_modules, dist, build), and what the `ignore` list of `.skribly/drift.json` names (`{
 * "ignore": ["folder/", "file.md"] }`). Findings carry the file and the line, and the exit code is 1 when there is
 * one, so CI can run it.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { text } from './lang.mjs'

export const DEFAULT_FILES = ['AGENTS.md']
export const IGNORE_FILE = path.join('.skribly', 'drift.json')

const GENERATED = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.cache', 'tmp'])
const SPAN = /(`+)([^`\n]+?)\1/g
const SCRIPT = /\b(?:npm|pnpm|yarn|bun)\s+run(?:-script)?\s+([A-Za-z0-9][\w:.-]*)/g
const BUILT_IN = /\b(?:npm|pnpm|yarn|bun)\s+(test|start)\b/g
const BARE_FILE = /^[A-Za-z0-9_][\w.-]*\.(?:json|md|mjs|cjs|js|ts|tsx|yml|yaml|toml|lock|sh|php|py)$/
const REPO_REF = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function repoFiles(root) {
  const result = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.split('\0').filter(Boolean) : null
}

function withoutFinalSlashes(value) {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

function withoutOuterSlashes(value) {
  let start = 0
  while (start < value.length && value[start] === '/') start += 1
  return withoutFinalSlashes(value.slice(start))
}

function foundBelow(files, value) {
  const v = withoutFinalSlashes(value)
  return files.some(
    (f) =>
      f === v ||
      f.startsWith(`${v}/`) ||
      f.startsWith(`${v}.`) ||
      f.endsWith(`/${v}`) ||
      f.includes(`/${v}/`) ||
      f.includes(`/${v}.`)
  )
}

function gitignored(root) {
  try {
    return readFileSync(path.join(root, '.gitignore'), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('!') && !/[*?[]/.test(l))
      .map((l) => withoutOuterSlashes(l))
      .filter(Boolean)
  } catch {
    return []
  }
}

function repoRef(root, code) {
  const [owner, repo] = code.split('/')
  if (!REPO_REF.test(code) || BARE_FILE.test(repo) || GENERATED.has(owner)) return false
  return !existsSync(path.join(root, code)) && !existsSync(path.join(root, owner))
}

function units(content) {
  const out = []
  let fenced = false
  let current = null
  content.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      current = null
      return
    }
    if (fenced) return
    if (!line.trim()) {
      current = null
      return
    }
    if (!current || LIST_ITEM.test(line) || /^#{1,6}\s/.test(line)) {
      current = []
      out.push(current)
    }
    current.push({ line: i + 1, text: line })
  })
  return out
}

const TOKEN_START = new Set(['"', "'", '['])
const TOKEN_END = new Set([')', '"', "'", ']', ',', '.', ';', ':', '!', '?'])

function candidate(token) {
  if (token.includes('(')) return null
  let start = 0
  while (start < token.length && TOKEN_START.has(token[start])) start += 1
  let end = token.length
  while (end > start && TOKEN_END.has(token[end - 1])) end -= 1
  let s = token.slice(start, end)
  if (!s || /^[-~/@$#]/.test(s) || /^\.[^/]*$/.test(s)) return null
  if (s.startsWith('./')) s = s.slice(2)
  const hole = s.search(/[<*{[$]/)
  if (hole >= 0) s = s.slice(0, s.lastIndexOf('/', hole) + 1)
  if (!s || s.includes('..') || /:\/\/|[=|>&,\s]/.test(s)) return null
  if (hole >= 0) return { value: s }
  if (s.includes('/')) return { value: s }
  if (BARE_FILE.test(s) && !/^[A-Z][a-z]+\.(?:js|ts|py)$/.test(s)) return { value: s }
  return null
}

function sibling(root, first) {
  return (
    /^[\w.-]+$/.test(first) && !existsSync(path.join(root, first)) && existsSync(path.join(root, '..', first, '.git'))
  )
}

function skipped(root, value, ignore, ignored) {
  const first = value.split('/')[0]
  if (value.split('/').some((segment) => GENERATED.has(segment))) return true
  if (sibling(root, first)) return true
  const clean = withoutFinalSlashes(value)
  if (ignored.some((i) => clean === i || clean.startsWith(`${i}/`))) return true
  return ignore.some((i) => value === i || (i.endsWith('/') && value.startsWith(i)))
}

export function checkDrift(root, { files: wanted = DEFAULT_FILES } = {}) {
  const pkg = readJson(path.join(root, 'package.json'))
  const scripts = pkg ? new Set(Object.keys(pkg.scripts ?? {})) : null
  const ignore = (readJson(path.join(root, IGNORE_FILE))?.ignore ?? []).filter((i) => typeof i === 'string')
  const ignored = gitignored(root)
  const files = repoFiles(root) ?? []
  const findings = []
  const seen = { paths: 0, scripts: 0 }
  const present = wanted.filter((f) => existsSync(path.join(root, f)))
  const missing = wanted.filter((f) => !present.includes(f))
  for (const file of present) {
    for (const unit of units(readFileSync(path.join(root, file), 'utf8'))) {
      const spans = unit.flatMap(({ line, text: t }) => [...t.matchAll(SPAN)].map((m) => ({ line, code: m[2].trim() })))
      const elsewhere = spans.some(({ code }) => repoRef(root, code))
      const built = new Set(unit.filter(({ text: t }) => /\bgenerated\b/i.test(t)).map(({ line }) => line))
      for (const { line, code } of spans) {
        if (scripts && !/(?:^|\s)(?:cd\s|-w\s|--workspaces?\b|--prefix\b)/.test(code)) {
          for (const m of code.matchAll(SCRIPT)) {
            seen.scripts++
            if (!scripts.has(m[1]) && !m[1].includes('*')) findings.push({ file, line, kind: 'script', value: m[1] })
          }
          for (const m of code.matchAll(BUILT_IN)) {
            seen.scripts++
            if (!scripts.has(m[1])) findings.push({ file, line, kind: 'script', value: m[1] })
          }
        }
        if (elsewhere || built.has(line) || /^(?:npm|pnpm|yarn|bun)\s/.test(code)) continue
        for (const token of code.split(/\s+/)) {
          const found = candidate(token)
          if (!found || skipped(root, found.value, ignore, ignored)) continue
          seen.paths++
          const exists = existsSync(path.join(root, found.value)) || foundBelow(files, found.value)
          if (!exists) findings.push({ file, line, kind: 'path', value: found.value })
        }
      }
    }
  }
  return { root, files: present, missing, checked: seen, findings }
}

export function formatDrift(result, t = text('en')) {
  const lines = result.findings.map((f) => t(`drift.${f.kind}`, f))
  for (const file of result.missing) lines.push(t('drift.noFile', { file }))
  lines.push(
    t('drift.summary', {
      count: result.findings.length,
      files: result.files.length,
      paths: result.checked.paths,
      scripts: result.checked.scripts
    })
  )
  return lines.join('\n')
}
