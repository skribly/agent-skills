/*
 * The rule dictionary: one rules/<technology>/<slug>/rule.md per rule (id, one-sentence title, severity, the
 * files it applies to, a public source, then Why, Fix and a bad and a good example). Validates every rule,
 * builds the rules.json index that manifest --write keeps up to date, and picks the rules for the files in hand
 * (a pattern without a slash matches the file name in any folder, as in .gitignore). `versions` (optional) names the
 * framework versions a rule is for, such as "15+". The rules of a skill in INDEXED_SKILLS are also written into that
 * skill's reference/<technology>.md, one line each, so the installed skill carries them without this repository.
 * `check` (optional) is a regular expression tried on each line of the files a rule applies to: short, without a
 * nested quantifier or a backreference, it must match a line of the bad example and no line of the good one.
 * `check-if` (optional, same limits) limits the check to files that contain a match anywhere, such as an import.
 * A rule without a check carries `review-only`: one sentence on why no line pattern is sound (something missing,
 * several lines, history or judgement), so every rule is either checked or read by a person or an agent.
 * checkProject runs those checks over a project (bounded file size, line length and number of findings) and
 * returns each finding with the rule id, file, line and source. Without --tech it runs only the technologies found
 * in the project (the manifests at the root, in the folders of the files given or of the manifests found, and the
 * file extensions), plus the stack-free groups in STACK_FREE; a rule whose `versions` floor is above every installed
 * or locked version of its technology is skipped, an unknown version keeps it, and the report counts what was skipped
 * and why. `.skribly/rules.json` (`{ "ignore": ["<pattern>", { "files": "<pattern>", "rules": ["<id>"] }] }`) names
 * the files whose findings are known and kept on purpose, such as the bad examples a test feeds the check: a pattern
 * ending in `/` is a folder, another one matches as in `applies`; an object limits the entry to the rules it names. An
 * ignored finding is counted, never printed, and an unknown rule id there is an error. rulesPage renders the whole dictionary as
 * .docs/reference/rules.md (one table per technology), the page other sites can be built from with rules.json.
 */

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { findVersion } from './docs-index.mjs'
import { parseFrontmatter } from './frontmatter.mjs'
import { text } from './lang.mjs'

export const RULES_DIR = 'rules'
export const RULES_INDEX = 'rules.json'
export const RULES_PAGE = '.docs/reference/rules.md'
export const RULES_CONFIG = '.skribly/rules.json'
export const SEVERITIES = ['critical', 'high', 'medium', 'low']
const SECTIONS = ['## Why', '## Fix', '## Examples']
export const CHECK_LIMITS = { pattern: 200, fileBytes: 1_000_000, line: 1000, files: 20_000, findings: 1000 }
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'out',
  'target',
  'bin',
  'obj',
  'coverage',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  '.dart_tool',
  '.terraform'
])
export const INDEXED_SKILLS = ['framework-guide']
export const TECH_NAMES = {
  nextjs: 'Next.js',
  react: 'React',
  vue: 'Vue',
  angular: 'Angular',
  express: 'Express',
  tailwind: 'Tailwind CSS',
  laravel: 'Laravel',
  django: 'Django',
  pydantic: 'Pydantic',
  sqlalchemy: 'SQLAlchemy',
  rails: 'Ruby on Rails',
  spring: 'Spring Boot',
  dotnet: '.NET',
  kubernetes: 'Kubernetes',
  flutter: 'Flutter',
  ci: 'CI (GitHub Actions)',
  data: 'Data science',
  database: 'Databases',
  docker: 'Docker',
  docs: 'Documentation',
  go: 'Go',
  infra: 'Infrastructure (Terraform)',
  java: 'Java',
  mobile: 'Mobile apps',
  node: 'Node.js',
  php: 'PHP',
  python: 'Python',
  security: 'Security',
  testing: 'Testing',
  hono: 'Hono',
  astro: 'Astro',
  drizzle: 'Drizzle ORM',
  'pg-boss': 'pg-boss',
  electron: 'Electron',
  postgres: 'PostgreSQL'
}

const dirs = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()

export const splitList = (value) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export function loadRules(repo) {
  const root = path.join(repo, RULES_DIR)
  if (!existsSync(root)) return []
  const rules = []
  for (const tech of dirs(root))
    for (const slug of dirs(path.join(root, tech))) {
      const rel = `${RULES_DIR}/${tech}/${slug}/rule.md`
      const file = path.join(repo, rel)
      if (!existsSync(file)) {
        rules.push({ rel, tech, slug, error: 'rule.md is missing' })
        continue
      }
      try {
        const { data, body } = parseFrontmatter(readFileSync(file, 'utf8'))
        rules.push({ rel, tech, slug, data, body })
      } catch (error) {
        rules.push({ rel, tech, slug, error: error.message })
      }
    }
  return rules
}

export function checkPatternProblem(pattern) {
  if (typeof pattern !== 'string' || !pattern) return 'check must be a non-empty string'
  if (pattern.length > CHECK_LIMITS.pattern) return `check is longer than ${CHECK_LIMITS.pattern} characters`
  try {
    new RegExp(pattern)
  } catch {
    return 'check is not a valid regular expression'
  }
  if (/\((?:[^()\\]|\\.)*[+*}]\)\??[+*{]/.test(pattern) || /\\\d/.test(pattern))
    return 'check nests a quantifier in a quantified group or uses a backreference, which can hang the match'
  return null
}

export function exampleParts(body) {
  const lines = (String(body).split('## Examples')[1] ?? '').split('\n').filter((l) => !/^\s*```/.test(l))
  const bad = lines.findIndex((l) => /\bbad\b/.test(l))
  const good = lines.findIndex((l) => /\bgood\b/.test(l))
  if (bad < 0 || good < bad) return null
  return { bad: lines.slice(bad + 1, good), good: lines.slice(good + 1) }
}

function reviewOnlyProblems(data, rel) {
  const reason = data['review-only']
  if (reason === undefined) return data.check === undefined ? [`${rel}: needs a check or a review-only reason`] : []
  if (data.check !== undefined) return [`${rel}: has both a check and a review-only reason`]
  if (typeof reason !== 'string' || !/^[A-Z`].*\.$/.test(reason) || reason.length > 160)
    return [`${rel}: review-only must be one sentence of at most 160 characters, ending with a full stop`]
  return []
}

function checkProblems(data, body, rel) {
  if (data.check === undefined) return data['check-if'] === undefined ? [] : [`${rel}: check-if needs a check`]
  const problem = checkPatternProblem(data.check)
  if (problem) return [`${rel}: ${problem}`]
  const ifProblem = data['check-if'] === undefined ? null : checkPatternProblem(data['check-if'])
  if (ifProblem) return [`${rel}: check-if: ${ifProblem.replace(/^check /, '')}`]
  const parts = exampleParts(body)
  if (!parts) return [`${rel}: check needs the bad example before the good one`]
  const re = new RegExp(data.check)
  const out = []
  if (!parts.bad.some((l) => re.test(l))) out.push(`${rel}: check matches no line of the bad example`)
  if (parts.good.some((l) => re.test(l))) out.push(`${rel}: check matches a line of the good example`)
  return out
}

export function ruleProblems(rule, skillNames = null) {
  if (rule.error) return [`${rule.rel}: ${rule.error}`]
  const { data, body, rel } = rule
  const out = []
  const want = `${rule.tech}/${rule.slug}`
  if (data.id !== want) out.push(`${rel}: id must be "${want}"`)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(rule.slug)) out.push(`${rel}: the folder name must be kebab-case`)
  const title = String(data.title ?? '')
  if (!title) out.push(`${rel}: title is missing`)
  else if (!/^[A-Z`].*\.$/.test(title) || /\.\s+[A-Z]/.test(title) || title.length > 160)
    out.push(`${rel}: title must be one sentence of at most 160 characters, ending with a full stop`)
  if (!SEVERITIES.includes(data.severity)) out.push(`${rel}: severity must be one of ${SEVERITIES.join(', ')}`)
  if (data.versions !== undefined && !/^\d+(\.\d+)*\+$/.test(String(data.versions)))
    out.push(`${rel}: versions must look like "15+" or "5.1+"`)
  if (!splitList(data.applies).length) out.push(`${rel}: applies must name the files the rule is for`)
  if (!data.source) out.push(`${rel}: source (the title of a public page) is missing`)
  if (!/^https:\/\/\S+$/.test(String(data.url ?? ''))) out.push(`${rel}: url must be the https address of the source`)
  if (data.skill && skillNames && !skillNames.has(data.skill)) out.push(`${rel}: skill "${data.skill}" does not exist`)
  for (const s of SECTIONS)
    if (!body.includes(`\n${s}\n`) && !body.startsWith(`${s}\n`)) out.push(`${rel}: ${s} is missing`)
  const examples = body.split('## Examples')[1] ?? ''
  if (!/\bbad\b/.test(examples) || !/\bgood\b/.test(examples))
    out.push(`${rel}: Examples needs a bad and a good case, marked in a comment`)
  out.push(...checkProblems(data, body, rel), ...reviewOnlyProblems(data, rel))
  return out
}

export function rulesIndex(rules) {
  const technologies = {}
  for (const r of rules) {
    if (r.error) continue
    const d = r.data
    ;(technologies[r.tech] ??= []).push({
      id: d.id,
      title: d.title,
      severity: d.severity,
      ...(d.versions ? { versions: d.versions } : {}),
      applies: splitList(d.applies),
      ...(d.skill ? { skill: d.skill } : {}),
      ...(d.check ? { check: d.check } : {}),
      ...(d['check-if'] ? { checkIf: d['check-if'] } : {}),
      ...(d['review-only'] ? { reviewOnly: d['review-only'] } : {}),
      source: d.source,
      url: d.url,
      file: r.rel
    })
  }
  return { version: 1, count: rules.filter((r) => !r.error).length, technologies }
}

export const serializeRules = (index) => `${JSON.stringify(index, null, 2)}\n`

const foldLineBreaks = (space) => (space.includes('\n') ? ' ' : space)

const section = (body, name) =>
  (body.split(`## ${name}`)[1] ?? '').split('\n## ')[0].trim().replace(/\s+/g, foldLineBreaks)

export function skillReferences(rules) {
  const files = new Map()
  for (const skill of INDEXED_SKILLS) {
    const byTech = new Map()
    for (const r of rules)
      if (!r.error && r.data.skill === skill) byTech.set(r.tech, [...(byTech.get(r.tech) ?? []), r])
    for (const [tech, list] of [...byTech].sort(([a], [b]) => a.localeCompare(b))) {
      const name = TECH_NAMES[tech] ?? tech
      const lines = list
        .sort(
          (a, b) =>
            SEVERITIES.indexOf(a.data.severity) - SEVERITIES.indexOf(b.data.severity) || a.slug.localeCompare(b.slug)
        )
        .map((r) => {
          const d = r.data
          const meta = d.versions ? `${d.severity}, ${d.versions}` : d.severity
          return `- **${d.id}** (${meta}): ${d.title} Fix: ${section(r.body, 'Fix')} [source](${d.url})`
        })
      files.set(
        `skills/${skill}/reference/${tech}.md`,
        `# ${name}: rules\n\nGenerated from \`rules/${tech}/\` by \`agent-skills manifest --write\`; change the rule files, not this one.\n\n${lines.join('\n')}\n`
      )
    }
  }
  return files
}

const cell = (text) => String(text).replace(/\|/g, '\\|')

export function rulesPage(rules) {
  const valid = rules.filter((r) => !r.error)
  const byTech = new Map()
  for (const r of valid) byTech.set(r.tech, [...(byTech.get(r.tech) ?? []), r])
  const checked = valid.filter((r) => r.data.check).length
  const out = [
    '# Rule dictionary',
    '',
    'Generated by `agent-skills manifest --write` from `rules/<technology>/<rule>/rule.md`; do not edit by hand.',
    `${valid.length} rules for ${byTech.size} technologies; ${checked} carry a line pattern that \`agent-skills rules --check\``,
    'runs over a project. `rules.json` holds the same fields as data, the rule files add why, the fix and examples.',
    ''
  ]
  for (const [tech, list] of [...byTech].sort(([a], [b]) => a.localeCompare(b))) {
    out.push(
      `## ${TECH_NAMES[tech] ?? tech}`,
      '',
      '| Rule | Severity | Versions | Check | Source |',
      '| --- | --- | --- | --- | --- |'
    )
    for (const r of list.sort(
      (a, b) =>
        SEVERITIES.indexOf(a.data.severity) - SEVERITIES.indexOf(b.data.severity) || a.slug.localeCompare(b.slug)
    )) {
      const d = r.data
      out.push(
        `| [\`${d.id}\`](../../${r.rel}): ${cell(d.title)} | ${d.severity} | ${d.versions ?? 'any'} | ${d.check ? 'yes' : 'no'} | [${cell(d.source)}](${d.url}) |`
      )
    }
    out.push('')
  }
  return out.join('\n')
}

export function rulesProblems(repo, skillNames) {
  const rules = loadRules(repo)
  if (!rules.length) return { errors: [], files: new Map() }
  const errors = rules.flatMap((r) => ruleProblems(r, skillNames))
  const ids = new Map()
  for (const r of rules) if (r.data?.id) ids.set(r.data.id, (ids.get(r.data.id) ?? 0) + 1)
  for (const [id, n] of ids) if (n > 1) errors.push(`rules: id "${id}" is used ${n} times`)
  const files = new Map([
    [RULES_INDEX, serializeRules(rulesIndex(rules))],
    [RULES_PAGE, rulesPage(rules)],
    ...skillReferences(rules)
  ])
  for (const [rel, content] of files) {
    let current = null
    try {
      current = readFileSync(path.join(repo, rel), 'utf8')
    } catch {}
    if (current === null) errors.push(`${rel} is missing: run \`node cli/agent-skills.mjs manifest --write\``)
    else if (current !== content)
      errors.push(`${rel} is out of date: run \`node cli/agent-skills.mjs manifest --write\``)
  }
  return { errors, files }
}

function globRegex(pattern) {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '*' && pattern[i + 1] === '*') {
      re += pattern[i + 2] === '/' ? '(?:.*/)?' : '.*'
      i += pattern[i + 2] === '/' ? 2 : 1
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

export function appliesTo(patterns, file) {
  const rel = file.split(path.sep).join('/').replace(/^\.\//, '')
  const base = rel.split('/').pop()
  return patterns.some((p) => (p.includes('/') ? globRegex(p).test(rel) : globRegex(p).test(base)))
}

export function selectRules(index, { tech = [], files = [], severity = null } = {}) {
  const floor = severity ? SEVERITIES.indexOf(severity) : SEVERITIES.length - 1
  if (floor < 0) throw new Error(`--severity must be one of ${SEVERITIES.join(', ')}`)
  const unknown = tech.filter((t) => !index.technologies[t])
  if (unknown.length)
    throw new Error(`no rules for ${unknown.join(', ')}; technologies: ${Object.keys(index.technologies).join(', ')}`)
  const out = []
  for (const [t, rules] of Object.entries(index.technologies)) {
    if (tech.length && !tech.includes(t)) continue
    for (const r of rules) {
      if (SEVERITIES.indexOf(r.severity) > floor) continue
      if (files.length && !files.some((f) => appliesTo(r.applies, f))) continue
      out.push(r)
    }
  }
  return out.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.id.localeCompare(b.id))
}

export function readRulesIndex(repo) {
  const file = path.join(repo, RULES_INDEX)
  if (!existsSync(file)) throw new Error(`${RULES_INDEX} not found in ${repo}`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

function projectFiles(root, dir = '', out = []) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (out.length >= CHECK_LIMITS.files) break
    const rel = dir ? `${dir}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) projectFiles(root, rel, out)
    } else if (e.isFile()) out.push(rel)
  }
  return out
}

function readText(file) {
  try {
    const st = lstatSync(file)
    if (!st.isFile() || st.size > CHECK_LIMITS.fileBytes) return null
    const text = readFileSync(file, 'utf8')
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

export const STACK_FREE = [
  'ci',
  'data',
  'database',
  'docker',
  'docs',
  'infra',
  'kubernetes',
  'mobile',
  'security',
  'testing'
]
const dep = (eco, pkg, versioned = true) => ({ eco, pkg, versioned })
const npm = (pkg, versioned) => dep('npm', pkg, versioned)
const STACK = {
  nextjs: { packages: [npm('next')] },
  react: { packages: [npm('react')] },
  vue: { packages: [npm('vue'), npm('nuxt', false)], ext: /\.vue$/ },
  angular: { packages: [npm('@angular/core')] },
  express: { packages: [npm('express')] },
  tailwind: { packages: [npm('tailwindcss')] },
  node: { files: ['package.json'] },
  laravel: { packages: [dep('composer', 'laravel/framework')] },
  php: { files: ['composer.json'], ext: /\.php$/ },
  django: { packages: [dep('pypi', 'django')] },
  pydantic: { packages: [dep('pypi', 'pydantic')] },
  sqlalchemy: { packages: [dep('pypi', 'sqlalchemy')] },
  python: { files: ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile'], ext: /\.(py|ipynb)$/ },
  rails: { packages: [dep('gem', 'rails')] },
  spring: { packages: [dep('maven', 'spring-boot')] },
  java: { files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], ext: /\.(java|kt)$/ },
  go: { files: ['go.mod'], ext: /\.go$/ },
  dotnet: { ext: /\.(cs|csproj|fsproj|sln)$/ },
  flutter: { pubspec: true },
  hono: { packages: [npm('hono')] },
  astro: { packages: [npm('astro')] },
  drizzle: { packages: [npm('drizzle-orm')] },
  'pg-boss': { packages: [npm('pg-boss')] },
  electron: { packages: [npm('electron')] },
  postgres: {
    packages: [
      npm('pg', false),
      npm('postgres', false),
      npm('@neondatabase/serverless', false),
      dep('pypi', 'psycopg', false),
      dep('pypi', 'psycopg2', false),
      dep('pypi', 'asyncpg', false)
    ]
  }
}
const MANIFEST_NAMES = new Set([
  'package.json',
  'composer.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'setup.cfg',
  'Pipfile',
  'Gemfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'go.mod',
  'pubspec.yaml'
])
const MAX_STACK_DIRS = 50

const knownVersion = (found) => {
  if (!found?.version) return null
  if (found.source === 'installed' || found.source === 'locked') return found.version
  return found.range === found.version ? found.version : null
}

const versionParts = (v) => String(v).replace(/\+$/, '').split(/[.-]/).map(Number).filter(Number.isFinite)

const isPrerelease = (v) => /^[^+]*?\d-[A-Za-z]/.test(String(v))
const releaseOf = (v) =>
  String(v)
    .replace(/\+.*$/, '')
    .replace(/-[A-Za-z].*$/, '')

export function compareVersions(a, b) {
  const x = versionParts(releaseOf(a))
  const y = versionParts(releaseOf(b))
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return Number(isPrerelease(b)) - Number(isPrerelease(a))
}

export const versionBelow = (version, floor) => compareVersions(version, floor) < 0
const highest = (list) => [...list].sort((a, b) => compareVersions(b, a))[0] ?? null

export function dotnetVersion(text) {
  const out = []
  for (const m of String(text).matchAll(/<TargetFrameworks?>([^<]+)</g))
    for (const t of m[1].split(';').map((s) => s.trim())) {
      const v =
        t.match(/^net(\d+\.\d+)/)?.[1] ??
        t.match(/^netcoreapp(\d+\.\d+)/)?.[1] ??
        t
          .match(/^net(\d)(\d)(\d?)$/)
          ?.slice(1)
          .filter(Boolean)
          .join('.')
      if (v) out.push(v)
    }
  return highest(out)
}

function stackDirs(list, given) {
  const dirs = new Set([''])
  for (const rel of list) {
    const parts = rel.split('/').slice(0, -1)
    if (given) for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
    else if (MANIFEST_NAMES.has(rel.split('/').pop())) dirs.add(parts.join('/'))
  }
  return [...dirs].slice(0, MAX_STACK_DIRS)
}

export function projectStack(root, list, { given = false } = {}) {
  const stack = new Map()
  const note = (tech, version) => stack.set(tech, [...(stack.get(tech) ?? []), version])
  const dirs = stackDirs(list, given)
  for (const dir of dirs) {
    const at = path.join(root, dir)
    const has = (name) => existsSync(path.join(at, name))
    for (const [tech, how] of Object.entries(STACK)) {
      for (const fw of how.packages ?? []) {
        const found = findVersion(at, fw)
        if (found) note(tech, fw.versioned ? knownVersion(found) : null)
      }
      if (how.files?.some(has)) note(tech, null)
      if (how.pubspec && /^\s*flutter\s*:/m.test(readText(path.join(at, 'pubspec.yaml')) ?? '')) note(tech, null)
    }
  }
  for (const [tech, how] of Object.entries(STACK))
    if (how.ext && list.some((rel) => how.ext.test(rel)) && !stack.has(tech)) note(tech, null)
  if (stack.has('dotnet')) {
    const projects = list.filter((rel) => /\.(csproj|fsproj)$/.test(rel)).slice(0, MAX_STACK_DIRS)
    if (projects.length)
      stack.set(
        'dotnet',
        projects.map((rel) => dotnetVersion(readText(path.join(root, rel)) ?? ''))
      )
  }
  return stack
}

export function readRulesConfig(root) {
  const file = path.join(root, ...RULES_CONFIG.split('/'))
  if (!existsSync(file)) return { ignore: [] }
  if (!lstatSync(file).isFile()) throw new Error(`${RULES_CONFIG} is not a plain file`)
  let data
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error(`${RULES_CONFIG} is not valid JSON`)
  }
  const list = data?.ignore ?? []
  const shape = `${RULES_CONFIG}: "ignore" is a list of path patterns or { "files": "<pattern>", "rules": ["<id>", ...] }`
  if (!Array.isArray(list)) throw new Error(shape)
  const ignore = list.map((entry) => {
    if (typeof entry === 'string' && entry.trim()) return { files: entry.trim(), rules: null }
    const ids = entry?.rules
    if (typeof entry?.files === 'string' && entry.files.trim() && Array.isArray(ids) && ids.length)
      if (ids.every((id) => typeof id === 'string' && id)) return { files: entry.files.trim(), rules: ids }
    throw new Error(shape)
  })
  return { ignore }
}

function ignoredBy(entries, rel, id) {
  return entries.some(
    (e) =>
      (!e.rules || e.rules.includes(id)) &&
      (e.files.endsWith('/') ? rel.startsWith(e.files.replace(/^\.\//, '')) : appliesTo([e.files], rel))
  )
}

function skipReason(rule, tech, stack, chosen) {
  if (!chosen && !STACK_FREE.includes(tech) && !stack.has(tech)) return { reason: 'not-in-project' }
  const versions = stack.get(tech)
  if (rule.versions && versions?.length && versions.every((v) => v && versionBelow(v, rule.versions)))
    return { reason: 'version', version: highest(versions) }
  return null
}

export function checkProject(index, root, { tech = [], files = [], severity = null } = {}) {
  const given = files.length > 0
  const list = (given ? files.map((f) => f.split(path.sep).join('/').replace(/^\.\//, '')) : projectFiles(root)).filter(
    (rel) => !path.isAbsolute(rel) && !rel.split('/').includes('..')
  )
  const stack = projectStack(root, list, { given })
  const skipped = []
  const picked = selectRules(index, { tech, severity }).filter((r) => {
    const t = r.id.split('/')[0]
    const skip = skipReason(r, t, stack, tech.length > 0)
    if (skip) skipped.push({ id: r.id, tech: t, ...(r.versions ? { versions: r.versions } : {}), ...skip })
    return !skip
  })
  const { ignore } = readRulesConfig(root)
  const known = new Set(Object.values(index.technologies).flatMap((list) => list.map((r) => r.id)))
  const unknownIds = [...new Set(ignore.flatMap((e) => e.rules ?? []))].filter((id) => !known.has(id))
  if (unknownIds.length) throw new Error(`${RULES_CONFIG} names unknown rule(s): ${unknownIds.join(', ')}`)
  const rules = picked.filter((r) => r.check)
  const reviewOnly = picked.filter((r) => !r.check).length
  const detected = Object.fromEntries(
    [...stack]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([t, versions]) => [t, versions.every(Boolean) ? highest(versions) : null])
  )
  const findings = []
  let scanned = 0
  let ignored = 0
  for (const rel of list) {
    let fit = rules.filter((r) => appliesTo(r.applies, rel))
    if (!fit.length) continue
    const text = readText(path.join(root, rel))
    if (text === null) continue
    fit = fit.filter((r) => !r.checkIf || new RegExp(r.checkIf, 'm').test(text))
    scanned++
    const lines = text.split(/\r?\n/)
    for (const r of fit) {
      const re = new RegExp(r.check)
      const skip = ignoredBy(ignore, rel, r.id)
      lines.forEach((line, i) => {
        if (findings.length >= CHECK_LIMITS.findings || !re.test(line.slice(0, CHECK_LIMITS.line))) return
        if (skip) ignored++
        else
          findings.push({
            file: rel,
            line: i + 1,
            id: r.id,
            severity: r.severity,
            ...(r.versions ? { versions: r.versions } : {}),
            title: r.title,
            source: r.source,
            url: r.url
          })
      })
    }
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.id.localeCompare(b.id))
  return {
    rules: rules.length,
    reviewOnly,
    scanned,
    findings,
    ignored,
    truncated: findings.length >= CHECK_LIMITS.findings,
    detected,
    skipped
  }
}

export function formatFindings(
  { rules, reviewOnly = 0, scanned, findings, ignored = 0, truncated, skipped = [] },
  t = text('en')
) {
  const lines = findings.map(
    (f) =>
      `${f.file}:${f.line} ${f.id} (${f.versions ? `${f.severity}, ${f.versions}` : f.severity}): ${f.title} ${f.url}`
  )
  const more = truncated ? t('rules.stopped', { limit: CHECK_LIMITS.findings }) : ''
  lines.push(t('rules.summary', { count: findings.length, more, scanned, rules }))
  if (ignored) lines.push(t('rules.ignored', { count: ignored, file: RULES_CONFIG }))
  if (reviewOnly) lines.push(t('rules.reviewOnly', { count: reviewOnly }))
  const absent = skipped.filter((s) => s.reason === 'not-in-project')
  if (absent.length)
    lines.push(
      t('rules.skippedAbsent', {
        count: absent.length,
        list: [...new Set(absent.map((s) => s.tech))].sort().join(', ')
      })
    )
  const older = skipped.filter((s) => s.reason === 'version')
  if (older.length)
    lines.push(
      t('rules.skippedVersion', {
        count: older.length,
        list: [...new Set(older.map((s) => `${s.tech} ${s.version}`))].sort().join(', ')
      })
    )
  return lines.join('\n')
}
