/*
 * Builds the plugin manifests that let Claude Code, Codex and Gemini CLI install this repository's skills/ folder as a
 * plugin or extension and update it themselves: .claude-plugin/plugin.json and marketplace.json (Claude Code plugins
 * and marketplaces; Codex reads the same marketplace file as its legacy-compatible location),
 * .codex-plugin/plugin.json (Codex plugins), .cursor-plugin/plugin.json (Cursor Plugins) and gemini-extension.json
 * (Gemini CLI extensions). The Cursor manifest names `skills` and sets `rules` to an empty list on purpose: without
 * the field Cursor would load every file under rules/ (the rule dictionary, not Cursor rules) as an always-on rule;
 * a project gets the glob-scoped Cursor rules from `agent-skills rules --write --agents cursor`.
 * .antigravity-plugin/plugin.json is the Antigravity plugin manifest (the folder form for repositories that also ship
 * the Claude and Cursor ones); Antigravity finds skills/ by default and reads rules only from files directly in rules/,
 * where the dictionary has folders only, so nothing of it loads as a rule. Every value comes from
 * package.json and skills.json, so `manifest --write` regenerates them and `manifest --check` fails when one
 * drifts, including the version. A .devin-plugin/ folder is refused (ADR 0002): Devin injects a plugin's root
 * AGENTS.md, the contributor guide of this repository, as an always-on rule in every session of the person's project.
 * The root plugin.json is the vendor-neutral Agent Plugins 1.0.0 manifest: its schema is closed, so it holds only
 * $schema, name, version, description, author, homepage, repository, license and keywords; skills/ is found by default.
 * hooks/hooks.json is the hooks file Claude Code, Codex and Gemini CLI read from a plugin, generated from PLUGIN_HOOKS;
 * it lists no hook while the guards stay opt-in through `agent-skills hooks install` (ADR 0005). Every manifest is
 * built from the one `common` object, so name, version, description and the rest cannot differ between agents, and
 * agent-specific skill fields (disable-model-invocation, Codex agents/openai.yaml) live only in each agent's copy.
 * Formats: agent-plugins.org/plugin-authors/manifest (read on 2026-12-11), code.claude.com/docs/en/plugins-reference, code.claude.com/docs/en/plugins/marketplace-reference,
 * developers.openai.com/codex/plugins/build, geminicli.com/docs/extensions/reference (read on 2026-11-19),
 * cursor.com/docs/reference/plugins, antigravity.google/docs/build-plugins (read on 2026-11-20).
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const PLUGIN_FILES = [
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.codex-plugin/plugin.json',
  'gemini-extension.json',
  '.cursor-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
  'plugin.json',
  'hooks/hooks.json'
]

export const AGENT_PLUGINS_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'

export const AGENT_PLUGINS_FIELDS = [
  '$schema',
  'name',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
  'extensions'
]

export const PLUGIN_HOOKS = {}

export const MARKETPLACE = 'skribly'

export const REFUSED_PLUGIN_DIRS = ['.devin-plugin']

export function parsePerson(value) {
  if (value && typeof value === 'object') return { name: value.name, ...(value.url ? { url: value.url } : {}) }
  const person = personParts(String(value || ''))
  if (!person) return { name: String(value || '') }
  return {
    name: person.name,
    ...(person.email ? { email: person.email } : {}),
    ...(person.url ? { url: person.url } : {})
  }
}

const isSpace = (char) => char !== undefined && /\s/.test(char)

function skipSpace(text, at) {
  while (at < text.length && isSpace(text[at])) at += 1
  return at
}

function personTail(text, at) {
  let p = skipSpace(text, at)
  let email
  let url
  if (text[p] === '<') {
    const close = text.indexOf('>', p + 1)
    if (close < 0 || close === p + 1) return null
    email = text.slice(p + 1, close)
    p = skipSpace(text, close + 1)
  }
  if (text[p] === '(') {
    const close = text.indexOf(')', p + 1)
    if (close < 0 || close === p + 1) return null
    url = text.slice(p + 1, close)
    p = skipSpace(text, close + 1)
  }
  return p === text.length ? { email, url } : null
}

function personParts(text) {
  const start = skipSpace(text, 0)
  if (text.length === 0) return null
  if (start === text.length) return { name: text[text.length - 1] }
  if (text[start] === '<' || text[start] === '(') {
    if (start === 0) return null
    const rest = personTail(text, start)
    return rest && { name: text[0], ...rest }
  }
  let end = start
  while (end < text.length && text[end] !== '<' && text[end] !== '(') end += 1
  let nameEnd = end
  while (nameEnd > start && isSpace(text[nameEnd - 1])) nameEnd -= 1
  const rest = personTail(text, end)
  return rest && { name: text.slice(start, nameEnd), ...rest }
}

export function repositoryUrl(pkg) {
  const raw = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || ''
  const github = /^github:([\w.-]+\/[\w.-]+)$/.exec(raw) || /^([\w.-]+\/[\w.-]+)$/.exec(raw)
  if (github) return `https://github.com/${github[1].replace(/\.git$/, '')}`
  return raw.replace(/^git\+/, '').replace(/\.git$/, '')
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`

export function pluginManifests(pkg, manifest) {
  const author = parsePerson(pkg.author)
  const repository = repositoryUrl(pkg)
  const categories = [...new Set((manifest?.skills || []).map((s) => s.category))]
  const common = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    author,
    homepage: pkg.homepage,
    repository,
    license: pkg.license,
    keywords: pkg.keywords
  }
  const { name, ...meta } = common
  const claudePlugin = { name, displayName: 'Agent Skills', ...meta }
  const claudeMarketplace = {
    name: MARKETPLACE,
    description: `Skribly plugins for coding agents: ${pkg.name} (install with claude plugin install ${pkg.name}@${MARKETPLACE})`,
    owner: author,
    plugins: [
      {
        name: pkg.name,
        source: './',
        description: pkg.description,
        author,
        homepage: pkg.homepage,
        repository,
        license: pkg.license,
        category: 'development',
        tags: categories
      }
    ]
  }
  const codexPlugin = {
    ...common,
    skills: './skills/',
    interface: {
      displayName: 'Agent Skills',
      shortDescription: `${manifest?.skills?.length ?? 0} portable skills for coding agents`,
      longDescription: pkg.description,
      developerName: author.name,
      category: 'Coding',
      capabilities: ['Skills'],
      websiteURL: pkg.homepage
    }
  }
  const gemini = { name: pkg.name, version: pkg.version, description: pkg.description }
  const cursorPlugin = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    author: { name: author.name, ...(author.email ? { email: author.email } : {}) },
    homepage: pkg.homepage,
    repository,
    license: pkg.license,
    keywords: pkg.keywords,
    logo: 'assets/logo.svg',
    skills: './skills/',
    rules: []
  }
  const antigravityPlugin = {
    $schema: 'https://antigravity.google/schemas/v1/plugin.json',
    name: pkg.name,
    displayName: 'Agent Skills',
    description: pkg.description,
    version: pkg.version,
    logo: 'assets/logo.svg',
    suggestedPrompts: [
      'Review my changes before I commit',
      'Plan this task as a spec first',
      'Audit this project for security problems'
    ],
    author,
    homepage: pkg.homepage,
    repository,
    license: pkg.license,
    keywords: pkg.keywords
  }
  const rootPlugin = {
    $schema: AGENT_PLUGINS_SCHEMA,
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    author,
    homepage: pkg.homepage,
    repository,
    license: pkg.license,
    keywords: pkg.keywords
  }
  const hooks = {
    description: `Hooks of the ${pkg.name} plugin, generated by manifest --write; none run by default, the guards are installed on request with agent-skills hooks install`,
    hooks: PLUGIN_HOOKS
  }
  return new Map([
    [PLUGIN_FILES[0], json(claudePlugin)],
    [PLUGIN_FILES[1], json(claudeMarketplace)],
    [PLUGIN_FILES[2], json(codexPlugin)],
    [PLUGIN_FILES[3], json(gemini)],
    [PLUGIN_FILES[4], json(cursorPlugin)],
    [PLUGIN_FILES[5], json(antigravityPlugin)],
    [PLUGIN_FILES[6], json(rootPlugin)],
    [PLUGIN_FILES[7], json(hooks)]
  ])
}

export function pluginProblems(repo, manifest) {
  let pkg
  try {
    pkg = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'))
  } catch {
    return { errors: [], files: new Map() }
  }
  const errors = []
  try {
    const version = readFileSync(path.join(repo, 'VERSION'), 'utf8').trim()
    if (version !== pkg.version) errors.push(`VERSION (${version}) differs from package.json (${pkg.version})`)
  } catch {}
  for (const dir of REFUSED_PLUGIN_DIRS)
    if (existsSync(path.join(repo, dir)))
      errors.push(
        `${dir}/ is refused by ADR 0002: Devin would load this repository's AGENTS.md as an always-on rule; Devin users run \`agent-skills install --target devin\``
      )
  const files = pluginManifests(pkg, manifest)
  for (const [rel, content] of files) {
    let current = null
    try {
      current = readFileSync(path.join(repo, rel), 'utf8')
    } catch {}
    if (current !== content)
      errors.push(
        `${rel} ${current === null ? 'is missing' : 'is out of date'}: run \`node cli/agent-skills.mjs manifest --write\``
      )
  }
  return { errors, files }
}
