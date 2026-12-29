/*
 * Where and in what format each agent gets a skill. Sources for every location: .docs/reference/adapters.md.
 *
 * Format "skills" (default): native Agent Skills folders.
 *   Claude Code reads .claude/skills; Codex, Cursor, Antigravity CLI, Gemini CLI, OpenCode, Copilot, Devin, Junie,
 *   Augment, Zed and Roo Code all read the shared .agents/skills in a project (one copy serves them all).
 *   Antigravity CLI does not read ~/.agents/skills, so at user scope it gets its own copy in
 *   ~/.gemini/antigravity-cli/skills. Kiro, Cline, Continue and Trae read only their own folders (.kiro/skills,
 *   .cline/skills, .continue/skills, .trae/skills; Cline and Continue also .claude/skills of a project, Trae
 *   .agents/skills behind a setting), so each gets its own copy unless a folder it reads is written anyway. Gemini CLI
 *   is legacy (Antigravity CLI replaced it on 2026-06-18) and keeps working. Agents whose skills are not slash
 *   commands (Gemini, OpenCode) also get a thin /<name> command that activates the skill.
 * SKILL_READERS lists, for each agent, every skill folder it reads (from the vendor pages named in
 *   .docs/reference/adapters.md). The installer uses it so an agent that already reads a folder written for another
 *   agent is not given a second copy, and doctor uses it to count how often each agent sees each skill.
 * Aliases: `windsurf` is `devin` (Windsurf is now Devin Desktop and reads .agents/skills; the old Windsurf target,
 *   workflows and rules, is planned only when `--legacy-windsurf` asks for it or an older install recorded it), and
 *   `amazonq` is `kiro` (Amazon Q Developer's CLI is now Kiro CLI). Targets left out of `all`: `roo` (Roo Code was
 *   archived on 2026-05-15; it still gets the shared copy on request) and `aider` (Aider has no skills folder; its
 *   adapter is the `read:` line agent-files writes into .aider.conf.yml).
 * A skill marked `metadata.invocation: manual` (it commits, pushes, posts or merges) is installed as a copy whose
 *   SKILL.md also carries the fields with which the agents that document one keep the model from starting it on its
 *   own (MANUAL_FIELDS); Codex reads agents/openai.yaml inside the skill, which manifest --write generates.
 * Format "rules": the classic per-agent files for older versions (Cursor .mdc rules, Windsurf rules,
 *   Copilot instructions, Gemini/OpenCode commands with the skill inlined) plus a support copy of the
 *   skill folder so reference/ and scripts/ links keep working.
 * Project instruction files for `agent-skills agent-files`: AGENTS.md is the single source; an agent that reads it
 * itself has `file: null`, the others get a thin generated pointer (style "import", "link", "rule" with front matter
 * that always applies, or "read" for a YAML config that loads AGENTS.md); `optIn` means the pointer is written only
 * when `--agents` names the agent, `skills: 'own'` that project skill copies for it are written only then too, and
 * `legacyFile` names a pointer an older version wrote, which `--prune` still recognises (by its marker) and removes.
 * Project skills are copied only when `--skills` names some. `marker: false` (CLAUDE.md, which the Skribly standard
 * keeps as the single line @AGENTS.md) means the pointer carries no generated marker. Gemini expands @{path} and
 * !{cmd} inside prompts, so skill text is neutralised before it is written. describeTargets (the `targets` table) and
 * usageHint (the "Try it" line of install) take their notes from cli/lang/<lang>/targets.json.
 */

import { existsSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { text } from './lang.mjs'
import { claudeHome, devinConfig, homeDir, toPosix, xdgConfig } from './paths.mjs'

const inHome = (env, ...parts) => path.join(homeDir(env), ...parts)

export const AGENTS = {
  claude: { label: 'Claude Code', bins: ['claude'], dirs: (env) => [claudeHome(env)], invoke: '/{name}' },
  codex: { label: 'Codex CLI', bins: ['codex'], dirs: (env) => [path.join(homeDir(env), '.codex')], invoke: '${name}' },
  cursor: {
    label: 'Cursor',
    bins: ['cursor-agent', 'cursor'],
    dirs: (env) => [path.join(homeDir(env), '.cursor')],
    invoke: '/{name}'
  },
  antigravity: {
    label: 'Antigravity CLI',
    bins: ['agy'],
    dirs: (env) => [
      path.join(homeDir(env), '.gemini', 'antigravity-cli'),
      path.join(homeDir(env), '.gemini', 'antigravity')
    ],
    invoke: '/{name}'
  },
  gemini: {
    label: 'Gemini CLI',
    legacy: 'replaced by Antigravity CLI on 2026-06-18',
    bins: ['gemini'],
    dirs: (env) => [path.join(homeDir(env), '.gemini')],
    invoke: '/{name}'
  },
  opencode: {
    label: 'OpenCode',
    bins: ['opencode'],
    dirs: (env) => [path.join(xdgConfig(env), 'opencode')],
    invoke: '/{name}'
  },
  windsurf: {
    label: 'Windsurf/Devin Desktop',
    bins: ['windsurf', 'devin-desktop'],
    dirs: (env) => [path.join(homeDir(env), '.codeium', 'windsurf')],
    invoke: '/{name}'
  },
  copilot: {
    label: 'GitHub Copilot',
    bins: ['copilot', 'code'],
    dirs: (env) => [path.join(homeDir(env), '.copilot')],
    invoke: '/{name}'
  },
  devin: { label: 'Devin', bins: ['devin'], dirs: (env) => [devinConfig(env)], invoke: '/{name}' },
  kiro: { label: 'Kiro', bins: ['kiro-cli', 'kiro'], dirs: (env) => [inHome(env, '.kiro')], invoke: '/{name}' },
  amazonq: {
    label: 'Amazon Q',
    legacy: 'its CLI is now Kiro CLI; the IDE plugin still reads .amazonq/rules',
    bins: ['q'],
    dirs: (env) => [inHome(env, '.aws', 'amazonq')],
    invoke: '/{name}'
  },
  junie: { label: 'Junie', bins: ['junie'], dirs: (env) => [inHome(env, '.junie')], invoke: '/{name}' },
  augment: { label: 'Augment', bins: ['auggie'], dirs: (env) => [inHome(env, '.augment')], invoke: '/{name}' },
  cline: { label: 'Cline', bins: ['cline'], dirs: (env) => [inHome(env, '.cline')], invoke: '/{name}' },
  continue: { label: 'Continue', bins: ['cn'], dirs: (env) => [inHome(env, '.continue')], invoke: '/{name}' },
  trae: { label: 'Trae', bins: ['trae'], dirs: (env) => [inHome(env, '.trae')], invoke: '/{name}' },
  zed: { label: 'Zed', bins: ['zed'], dirs: (env) => [path.join(xdgConfig(env), 'zed')], invoke: '/{name}' },
  roo: {
    label: 'Roo Code',
    legacy: 'archived on 2026-05-15',
    bins: [],
    dirs: (env) => [inHome(env, '.roo')],
    invoke: '/{name}'
  },
  aider: {
    label: 'Aider',
    bins: ['aider'],
    dirs: (env) => [inHome(env, '.aider.conf.yml')],
    invoke: 'no skills; AGENTS.md through .aider.conf.yml'
  }
}

export const AGENT_IDS = Object.keys(AGENTS)
export const DEFAULT_TARGETS = ['claude', 'codex', 'cursor', 'antigravity', 'gemini', 'opencode', 'copilot', 'devin']
export const TARGETS = [...DEFAULT_TARGETS, 'kiro', 'junie', 'augment', 'cline', 'continue', 'trae', 'zed']
export const ALIASES = { windsurf: 'devin', amazonq: 'kiro' }
export const ALIAS_NOTES = {
  windsurf:
    'Windsurf is now Devin Desktop and reads .agents/skills, so it gets what --target devin installs (--legacy-windsurf still writes .windsurf/workflows for one minor release)',
  amazonq:
    "Amazon Q Developer's CLI is now Kiro CLI, so it gets what --target kiro installs (the IDE plugin's .amazonq/rules pointer: agent-skills agent-files --agents amazonq)"
}
export const LEGACY_TARGETS = ['windsurf']
export const EXPLICIT_TARGETS = ['roo', 'aider']
export const NO_SKILL_TARGETS = ['aider']
export const EXPLICIT_NOTES = {
  roo: 'Roo Code was archived on 2026-05-15; it gets the shared .agents/skills copy, and nothing new is added for it',
  aider:
    'Aider has no skills folder; agent-skills agent-files --agents aider loads AGENTS.md through .aider.conf.yml instead'
}
export const SHARED_READERS = [
  'codex',
  'cursor',
  'antigravity',
  'gemini',
  'opencode',
  'copilot',
  'devin',
  'junie',
  'augment',
  'zed',
  'roo'
]
export const MANUAL_FIELDS = ['disable-model-invocation: true', 'triggers: [user]']
const WINDSURF_CHANNELS = ['windsurf', 'windsurf-next', 'windsurf-insiders']

export const SKILL_READERS = {
  claude: {
    user: (env) => [path.join(claudeHome(env), 'skills')],
    project: ['.claude/skills'],
    precedence: true,
    source: 'https://code.claude.com/docs/en/skills'
  },
  codex: {
    user: (env) => [inHome(env, '.agents', 'skills')],
    project: ['.agents/skills'],
    precedence: false,
    source: 'https://learn.chatgpt.com/docs/build-skills'
  },
  cursor: {
    user: (env) => [
      inHome(env, '.agents', 'skills'),
      inHome(env, '.cursor', 'skills'),
      inHome(env, '.claude', 'skills'),
      inHome(env, '.codex', 'skills')
    ],
    project: ['.agents/skills', '.cursor/skills', '.claude/skills', '.codex/skills'],
    precedence: false,
    source: 'https://cursor.com/docs/skills'
  },
  antigravity: {
    user: (env) => [inHome(env, '.gemini', 'antigravity-cli', 'skills'), inHome(env, '.gemini', 'skills')],
    project: ['.agents/skills'],
    precedence: false,
    source: 'https://antigravity.google/docs/cli/gcli-migration.md'
  },
  gemini: {
    user: (env) => [inHome(env, '.gemini', 'skills'), inHome(env, '.agents', 'skills')],
    project: ['.gemini/skills', '.agents/skills'],
    precedence: true,
    source: 'https://geminicli.com/docs/cli/skills/'
  },
  opencode: {
    user: (env) => [
      path.join(xdgConfig(env), 'opencode', 'skills'),
      inHome(env, '.claude', 'skills'),
      inHome(env, '.agents', 'skills')
    ],
    project: ['.opencode/skills', '.claude/skills', '.agents/skills'],
    precedence: true,
    source: 'https://opencode.ai/docs/skills/'
  },
  copilot: {
    user: (env) => [inHome(env, '.copilot', 'skills'), inHome(env, '.agents', 'skills')],
    userSome: (env) => [inHome(env, '.claude', 'skills')],
    project: ['.github/skills', '.claude/skills', '.agents/skills'],
    precedence: false,
    source: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills'
  },
  devin: {
    user: (env) => [
      inHome(env, '.agents', 'skills'),
      path.join(devinConfig(env), 'skills'),
      ...WINDSURF_CHANNELS.map((c) => inHome(env, '.codeium', c, 'skills')),
      inHome(env, '.kiro', 'skills'),
      inHome(env, '.copilot', 'skills'),
      inHome(env, '.codex', 'skills')
    ],
    project: [
      '.agents/skills',
      '.devin/skills',
      '.windsurf/skills',
      '.codeium/skills',
      '.kiro/skills',
      '.claude/skills',
      '.github/skills',
      '.codex/skills'
    ],
    precedence: false,
    source: 'https://docs.devin.ai/cli/extensibility/skills/overview'
  },
  kiro: {
    user: (env) => [inHome(env, '.kiro', 'skills')],
    project: ['.kiro/skills'],
    precedence: true,
    source: 'https://kiro.dev/docs/skills/'
  },
  junie: {
    user: (env) => [inHome(env, '.junie', 'skills'), inHome(env, '.agents', 'skills')],
    project: ['.junie/skills', '.agents/skills'],
    precedence: false,
    source: 'https://junie.jetbrains.com/docs/agent-skills.html'
  },
  augment: {
    user: (env) => [
      inHome(env, '.augment', 'skills'),
      inHome(env, '.claude', 'skills'),
      inHome(env, '.agents', 'skills')
    ],
    project: ['.augment/skills', '.claude/skills', '.agents/skills'],
    precedence: true,
    source: 'https://docs.augmentcode.com/cli/skills'
  },
  cline: {
    user: (env) => [inHome(env, '.cline', 'skills')],
    project: ['.cline/skills', '.clinerules/skills', '.claude/skills'],
    precedence: false,
    source: 'https://docs.cline.bot/features/skills'
  },
  continue: {
    user: (env) => [inHome(env, '.continue', 'skills')],
    project: ['.continue/skills', '.claude/skills'],
    precedence: false,
    source: 'https://github.com/vercel-labs/skills/blob/main/docs/agents.md'
  },
  trae: {
    user: (env) => [inHome(env, '.trae', 'skills')],
    project: ['.trae/skills', '.agents/skills'],
    precedence: true,
    source: 'https://docs.trae.ai/ide/skills'
  },
  zed: {
    user: (env) => [inHome(env, '.agents', 'skills')],
    project: ['.agents/skills'],
    precedence: false,
    source: 'https://zed.dev/docs/ai/skills'
  },
  roo: {
    user: (env) => [inHome(env, '.roo', 'skills'), inHome(env, '.agents', 'skills')],
    project: ['.roo/skills', '.agents/skills'],
    precedence: false,
    source: 'https://roocodeinc.github.io/Roo-Code/features/skills'
  }
}

export const OWN_FOLDER = { kiro: '.kiro', cline: '.cline', continue: '.continue', trae: '.trae' }

const canonical = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}

export function readerDirs(agent, { scope, root, env = process.env }) {
  const readers = SKILL_READERS[ALIASES[agent] || agent]
  if (!readers) return []
  return scope === 'user' ? readers.user(env) : readers.project.map((rel) => path.join(root, ...rel.split('/')))
}

export function allReaderDirs(agent, { project, env = process.env } = {}) {
  const readers = SKILL_READERS[ALIASES[agent] || agent]
  if (!readers) return []
  const dirs = [...readers.user(env), ...(readers.userSome ? readers.userSome(env) : [])]
  if (project) dirs.push(...readers.project.map((rel) => path.join(path.resolve(project), ...rel.split('/'))))
  const seen = new Set()
  return dirs.filter((d) => {
    const key = canonical(d)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const skillNames = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && existsSync(path.join(dir, e.name, 'SKILL.md')))
      .map((e) => e.name)
  } catch {
    return []
  }
}

export function skillVisibility({ agents = TARGETS, project, env = process.env } = {}) {
  const out = {}
  for (const agent of agents) {
    const seen = new Map()
    for (const dir of allReaderDirs(agent, { project, env }))
      for (const name of skillNames(dir)) seen.set(name, [...(seen.get(name) || []), dir])
    const precedence = SKILL_READERS[ALIASES[agent] || agent]?.precedence
    out[agent] = {
      skills: seen.size,
      duplicates: precedence
        ? []
        : [...seen]
            .filter(([, dirs]) => dirs.length > 1)
            .map(([name, dirs]) => ({ name, dirs }))
            .sort((a, b) => a.name.localeCompare(b.name)),
      counts: Object.fromEntries([...seen].map(([name, dirs]) => [name, precedence ? 1 : dirs.length]))
    }
  }
  return out
}

export const INSTRUCTION_AGENTS = [
  'claude',
  'codex',
  'cursor',
  'antigravity',
  'gemini',
  'opencode',
  'copilot',
  'devin',
  'kiro',
  'amazonq',
  'junie',
  'augment',
  'cline',
  'continue',
  'aider',
  'trae',
  'zed'
]
export const INSTRUCTION_FILES = {
  claude: {
    file: 'CLAUDE.md',
    style: 'import',
    importLine: '@AGENTS.md',
    marker: false,
    skills: 'claude',
    checked: '2026-11-11',
    source: 'https://code.claude.com/docs/en/memory'
  },
  codex: {
    file: null,
    skills: 'shared',
    checked: '2026-11-11',
    source: 'https://developers.openai.com/codex/guides/agents-md'
  },
  cursor: {
    file: null,
    legacyFile: '.cursor/rules/agents.mdc',
    skills: 'shared',
    checked: '2026-11-11',
    source: 'https://cursor.com/docs/rules',
    note: 'Docs: "Cursor supports AGENTS.md in the project root and subdirectories." (confirmed 2026-11-11)'
  },
  antigravity: {
    file: null,
    skills: 'shared',
    checked: '2026-11-19',
    source: 'https://antigravity.google/docs/cli/gcli-migration.md',
    note: 'Docs: workspace rules are read from GEMINI.md and AGENTS.md (2026-11-19)'
  },
  gemini: {
    file: 'GEMINI.md',
    optIn: true,
    style: 'import',
    importLine: '@./AGENTS.md',
    skills: 'shared',
    checked: '2026-11-11',
    source: 'https://geminicli.com/docs/cli/gemini-md/'
  },
  opencode: { file: null, skills: 'shared', checked: '2026-11-11', source: 'https://opencode.ai/docs/rules/' },
  copilot: {
    file: '.github/copilot-instructions.md',
    style: 'link',
    skills: 'shared',
    checked: '2026-11-11',
    source: 'https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions',
    note: 'Docs: agent instructions in AGENTS.md are "currently not supported by all Copilot features"; pointer kept (2026-11-11)'
  },
  devin: {
    file: null,
    skills: 'shared',
    checked: '2026-11-11',
    source: 'https://docs.devin.ai/onboard-devin/agents-md'
  },
  kiro: {
    file: null,
    skills: 'own',
    checked: '2026-11-19',
    source: 'https://kiro.dev/docs/steering/',
    note: 'Docs: AGENTS.md is always included, next to .kiro/steering (2026-11-19)'
  },
  amazonq: {
    file: '.amazonq/rules/agents.md',
    optIn: true,
    style: 'link',
    skills: 'none',
    checked: '2026-11-19',
    source: 'https://kiro.dev/docs/upgrade-guides/migrating-from-q/',
    note: 'Kiro CLI reads .amazonq only when .kiro is missing; the pointer is for the Amazon Q IDE plugin (2026-11-19)'
  },
  junie: {
    file: null,
    skills: 'shared',
    checked: '2026-11-19',
    source: 'https://junie.jetbrains.com/docs/agent-skills.html',
    note: 'Docs: .junie/AGENTS.md, then AGENTS.md; the project .agents/skills is read in a trusted project (2026-11-19)'
  },
  augment: { file: null, skills: 'shared', checked: '2026-11-19', source: 'https://docs.augmentcode.com/cli/rules' },
  cline: {
    file: null,
    skills: 'own',
    checked: '2026-11-19',
    source: 'https://docs.cline.bot/features/cline-rules',
    note: 'Docs: AGENTS.md is read next to .clinerules/ (2026-11-19)'
  },
  continue: {
    file: '.continue/rules/agents.md',
    optIn: true,
    style: 'rule',
    skills: 'own',
    checked: '2026-11-19',
    source: 'https://docs.continue.dev/customize/deep-dives/rules',
    note: 'The rules page names no AGENTS.md, so a rule with alwaysApply: true points to it (2026-11-19)'
  },
  aider: {
    file: '.aider.conf.yml',
    optIn: true,
    style: 'read',
    skills: 'none',
    checked: '2026-11-19',
    source: 'https://aider.chat/docs/usage/conventions.html',
    note: 'Aider has no skills; `read:` loads AGENTS.md as a read-only conventions file (2026-11-19)'
  },
  trae: {
    file: '.trae/rules/agents.md',
    optIn: true,
    style: 'link',
    skills: 'own',
    checked: '2026-11-19',
    source: 'https://docs.trae.ai/ide/rules',
    note: 'Trae reads AGENTS.md only when a setting is on, so a project rule points to it (2026-11-19)'
  },
  zed: {
    file: null,
    skills: 'shared',
    checked: '2026-11-19',
    source: 'https://zed.dev/docs/ai/instructions',
    note: 'Docs: the first of .rules, .cursorrules, ..., AGENTS.md, CLAUDE.md is read (2026-11-19)'
  }
}

const GENERATED =
  'Generated by agent-skills from skills/{name}/SKILL.md. Reinstall or run `agent-skills sync` to update; edits are overwritten.'
const note = (name) => GENERATED.replace('{name}', name)

function bases(scope, root, env) {
  const user = scope === 'user'
  const home = homeDir(env)
  const config = xdgConfig(env)
  return {
    claudeSkills: user ? path.join(claudeHome(env), 'skills') : path.join(root, '.claude', 'skills'),
    sharedSkills: path.join(user ? home : root, '.agents', 'skills'),
    antigravitySkills: user ? path.join(home, '.gemini', 'antigravity-cli', 'skills') : null,
    geminiCommands: path.join(user ? path.join(home, '.gemini') : path.join(root, '.gemini'), 'commands'),
    geminiSupport: path.join(user ? path.join(home, '.gemini') : path.join(root, '.gemini'), 'agent-skills'),
    opencodeCommands: path.join(user ? path.join(config, 'opencode') : path.join(root, '.opencode'), 'commands'),
    opencodeSupport: path.join(user ? path.join(config, 'opencode') : path.join(root, '.opencode'), 'agent-skills'),
    windsurfWorkflows: user
      ? path.join(home, '.codeium', 'windsurf', 'global_workflows')
      : path.join(root, '.windsurf', 'workflows'),
    windsurfRules: user ? null : path.join(root, '.windsurf', 'rules'),
    windsurfSupport: user ? null : path.join(root, '.windsurf', 'agent-skills'),
    cursorRules: user ? null : path.join(root, '.cursor', 'rules'),
    cursorSupport: user ? null : path.join(root, '.cursor', 'agent-skills'),
    copilotInstructions: user
      ? path.join(home, '.copilot', 'instructions')
      : path.join(root, '.github', 'instructions'),
    copilotSupport: user ? path.join(home, '.copilot', 'agent-skills') : path.join(root, '.github', 'agent-skills'),
    ownSkills: (target) => path.join(user ? home : root, OWN_FOLDER[target], 'skills')
  }
}

export function withManualFields(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(eol)
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  if (end < 0) return text
  const present = new Set(lines.slice(1, end).map((l) => l.split(':')[0]))
  const add = MANUAL_FIELDS.filter((f) => !present.has(f.split(':')[0]))
  return [...lines.slice(0, end), ...add, ...lines.slice(end)].join(eol)
}

const yamlString = (s) => JSON.stringify(String(s))
const firstSentence = (s, max = 180) => {
  const sentence = String(s).split(/(?<=\.)\s/)[0]
  if (sentence.length <= max) return sentence
  const cut = sentence.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:(]+$/, '')}…`
}

const supportRef = (dir, scope, root) => (scope === 'user' ? toPosix(dir) : toPosix(path.relative(root, dir)))

const RELATIVE_NOTES = ['(path relative to this file', '(paths relative to this file']
const NOTE_SPACE = /\s/

function withoutRelativeNotes(body) {
  const parts = []
  let copied = 0
  let search = 0
  const lastClose = body.lastIndexOf(')')
  for (let at = body.indexOf('(path', search); at !== -1 && at < lastClose; at = body.indexOf('(path', search)) {
    const prefix = RELATIVE_NOTES.find((text) => body.startsWith(text, at))
    if (prefix === undefined) {
      search = at + 1
      continue
    }
    let start = at
    while (start > copied && NOTE_SPACE.test(body[start - 1])) start -= 1
    const close = body.indexOf(')', at + prefix.length)
    parts.push(body.slice(copied, start))
    copied = close + 1
    search = copied
  }
  parts.push(body.slice(copied))
  return parts.join('')
}

export function rewriteBody(body, prefix) {
  return withoutRelativeNotes(body)
    .replace(/(\]\(|`|\s|\()((?:reference|scripts|templates)\/)/g, `$1${prefix}/$2`)
    .trim()
}

const hasSupportFiles = (skill) => ['reference', 'scripts', 'templates'].some((d) => skill.extras?.includes(d))

export function geminiToml({ name, description, prompt }) {
  const safe = prompt
    .replace(/([@!])\{/g, '$1\u200b{')
    .replace(/\\/g, '\\\\')
    .replace(/"""/g, '""\\"')
  return `# ${note(name)}\ndescription = ${JSON.stringify(description)}\nprompt = """\n${safe}\n"""\n`
}

const thinPrompt = (skill, how) =>
  [
    `Use the \`${skill.name}\` agent skill and follow its SKILL.md exactly. ${how}`,
    `If the skill is not available, read \`.agents/skills/${skill.name}/SKILL.md\` in this project or \`~/.agents/skills/${skill.name}/SKILL.md\`.`
  ].join('\n')

function geminiCommand(skill, { inline, support }) {
  const prompt = inline
    ? `${rewriteBody(skill.body, support)}\n\nArguments: {{args}}`
    : `${thinPrompt(skill, 'Activate it with the activate_skill tool first.')}\n\nArguments: {{args}}`
  return geminiToml({ name: skill.name, description: firstSentence(skill.description), prompt })
}

function opencodeCommand(skill, { inline, support }) {
  const body = inline ? rewriteBody(skill.body, support) : thinPrompt(skill, 'Load it with the skill tool first.')
  return `---\ndescription: ${yamlString(firstSentence(skill.description))}\n---\n<!-- ${note(skill.name)} -->\n\n${body}\n\nArguments: $ARGUMENTS\n`
}

function windsurfWorkflow(skill) {
  return `---\ndescription: ${yamlString(firstSentence(skill.description))}\n---\n<!-- ${note(skill.name)} -->\n\n${thinPrompt(skill, `It is also available as @${skill.name}.`)}\n\nApply it to the request that came with this /${skill.name} command.\n`
}

function cursorRule(skill, support) {
  return `---\ndescription: ${yamlString(skill.description)}\nglobs:\nalwaysApply: false\n---\n<!-- ${note(skill.name)} -->\n\n${rewriteBody(skill.body, support)}\n`
}

function windsurfRule(skill, support) {
  return `---\ntrigger: model_decision\ndescription: ${yamlString(skill.description)}\n---\n<!-- ${note(skill.name)} -->\n\n${rewriteBody(skill.body, support)}\n`
}

function copilotInstructions(skill, support) {
  return `---\nname: ${yamlString(skill.title || skill.name)}\ndescription: ${yamlString(skill.description)}\n---\n<!-- ${note(skill.name)} -->\n\n${rewriteBody(skill.body, support)}\n`
}

export function planTarget(target, skill, { scope, root, env = process.env, format = 'skills' }) {
  const b = bases(scope, root, env)
  const ops = []
  const manual = skill.invocation === 'manual' ? { manual: true } : {}
  const dir = (p, role, extra = {}) => ops.push({ path: p, kind: 'dir', source: skill.dir, role, ...extra })
  const file = (p, content, role) => ops.push({ path: p, kind: 'file', content, role })
  const shared = () => dir(path.join(b.sharedSkills, skill.name), 'shared skill', { shared: true, ...manual })
  const support = (base) => {
    if (!hasSupportFiles(skill)) return null
    const p = path.join(base, skill.name)
    dir(p, 'support files')
    return supportRef(p, scope, root)
  }
  const skip = (reason) => ({ ops: [], skipped: reason })

  if (target === 'claude') {
    dir(path.join(b.claudeSkills, skill.name), 'skill', manual)
    return { ops }
  }
  if (['codex', 'devin', 'junie', 'augment', 'zed', 'roo'].includes(target)) {
    shared()
    return { ops }
  }
  if (target === 'antigravity') {
    if (b.antigravitySkills) dir(path.join(b.antigravitySkills, skill.name), 'skill', manual)
    else shared()
    return { ops }
  }
  if (OWN_FOLDER[target]) {
    dir(path.join(b.ownSkills(target), skill.name), 'skill', { reusable: true, ...manual })
    return { ops }
  }
  if (target === 'aider') return skip(EXPLICIT_NOTES.aider)
  if (format === 'skills') {
    shared()
    if (target === 'gemini')
      file(path.join(b.geminiCommands, `${skill.name}.toml`), geminiCommand(skill, { inline: false }), 'command')
    if (target === 'opencode')
      file(path.join(b.opencodeCommands, `${skill.name}.md`), opencodeCommand(skill, { inline: false }), 'command')
    if (target === 'windsurf')
      file(path.join(b.windsurfWorkflows, `${skill.name}.md`), windsurfWorkflow(skill), 'workflow')
    return { ops }
  }
  if (target === 'cursor') {
    if (!b.cursorRules)
      return skip('Cursor keeps user rules in its settings UI, not on disk; use --format skills for user scope')
    const ref = support(b.cursorSupport) || ''
    file(path.join(b.cursorRules, `${skill.name}.mdc`), cursorRule(skill, ref), 'rule')
    return { ops }
  }
  if (target === 'windsurf') {
    if (!b.windsurfRules)
      return skip('Windsurf has a single global_rules.md at user scope; use --format skills for user scope')
    const ref = support(b.windsurfSupport) || ''
    const content = windsurfRule(skill, ref)
    file(path.join(b.windsurfRules, `${skill.name}.md`), content, 'rule')
    return {
      ops,
      warning:
        content.length > 12000 ? `${skill.name}: Windsurf rule is ${content.length} chars (limit 12000)` : undefined
    }
  }
  if (target === 'copilot') {
    const ref = support(b.copilotSupport) || ''
    file(
      path.join(b.copilotInstructions, `${skill.name}.instructions.md`),
      copilotInstructions(skill, ref),
      'instructions'
    )
    return { ops }
  }
  if (target === 'gemini') {
    const ref = support(b.geminiSupport) || ''
    file(
      path.join(b.geminiCommands, `${skill.name}.toml`),
      geminiCommand(skill, { inline: true, support: ref }),
      'command'
    )
    return { ops }
  }
  if (target === 'opencode') {
    const ref = support(b.opencodeSupport) || ''
    file(
      path.join(b.opencodeCommands, `${skill.name}.md`),
      opencodeCommand(skill, { inline: true, support: ref }),
      'command'
    )
    return { ops }
  }
  return skip(`unknown target ${target}`)
}

export function describeTargets(scope, t = text('en')) {
  const p = scope === 'user'
  const legacy = `  (${t('targets.legacy')})`
  const rules = (file) => `  (${t('targets.rules', { file })})`
  const orClaude = `  (${t('targets.orClaude')})`
  return {
    claude: p ? '~/.claude/skills/<name>' : '.claude/skills/<name>',
    codex: p ? '~/.agents/skills/<name>' : '.agents/skills/<name>',
    cursor: p ? '~/.agents/skills/<name>' : `.agents/skills/<name>${rules('.cursor/rules/<name>.mdc')}`,
    antigravity: p ? '~/.gemini/antigravity-cli/skills/<name>' : '.agents/skills/<name>',
    gemini: p
      ? `~/.agents/skills/<name> + ~/.gemini/commands/<name>.toml${legacy}`
      : `.agents/skills/<name> + .gemini/commands/<name>.toml${legacy}`,
    opencode: p
      ? '~/.agents/skills/<name> + ~/.config/opencode/commands/<name>.md'
      : '.agents/skills/<name> + .opencode/commands/<name>.md',
    windsurf: t('targets.windsurf'),
    copilot: p
      ? '~/.agents/skills/<name>'
      : `.agents/skills/<name>${rules('.github/instructions/<name>.instructions.md')}`,
    devin: p ? '~/.agents/skills/<name>' : '.agents/skills/<name>',
    kiro: p ? '~/.kiro/skills/<name>' : '.kiro/skills/<name>',
    amazonq: t('targets.amazonq'),
    junie: p ? '~/.agents/skills/<name>' : `.agents/skills/<name>  (${t('targets.trusted')})`,
    augment: p ? '~/.agents/skills/<name>' : '.agents/skills/<name>',
    cline: p ? '~/.cline/skills/<name>' : `.cline/skills/<name>${orClaude}`,
    continue: p ? '~/.continue/skills/<name>' : `.continue/skills/<name>${orClaude}`,
    trae: p ? '~/.trae/skills/<name>' : '.trae/skills/<name>',
    zed: p ? '~/.agents/skills/<name>' : '.agents/skills/<name>',
    roo: t('targets.roo'),
    aider: t('targets.aider')
  }
}

export function usageHint(target, format, name, t = text('en')) {
  const arg = name === 'task' ? ' 123' : ''
  if (target === 'codex') return `$${name}${arg}`
  if (format === 'rules') {
    if (target === 'cursor' || target === 'windsurf') return t('hint.auto', { name })
    if (target === 'copilot') return t('hint.attach', { name })
  }
  if (target === 'windsurf') return t('hint.or', { name, arg })
  return `/${name}${arg}`
}
