/*
 * Which skills fit a project and which agents a person uses. projectTags turns the project profile and the stack
 * detection of shared/scripts/stack.mjs into stack tags (STACK_TAGS in skills.mjs): the runtimes of the profile plus
 * web, backend, database, docker, data, llm (a model provider's SDK or an agent framework), skribly (a repository of the
 * Skribly ecosystem: its origin, a @skribly package or the plan those skills read) and skribly-app. A skill
 * fits when it declares no metadata.stacks (a general skill) or shares at least one tag with the project. agentsInUse
 * lists the agents with files in the project, a command on PATH, a config folder in home or a recorded install,
 * mapped to install targets.
 * The project settings in .skribly/agent-skills.json keep the skills a person enabled or disabled by hand.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runSync } from '../../shared/scripts/launch.mjs'
import { detectStack, listFiles } from '../../shared/scripts/stack.mjs'
import { AGENTS, ALIASES, TARGETS } from './adapters.mjs'
import { which } from './doctor.mjs'
import { readRecord } from './installer.mjs'
import { STACK_TAGS } from './skills.mjs'
import { fail } from './lang.mjs'

export const SETTINGS_PATH = '.skribly/agent-skills.json'

const WEB_FRAMEWORKS = [
  'nextjs',
  'nuxt',
  'sveltekit',
  'angular',
  'astro',
  'remix',
  'vite',
  'react',
  'vue',
  'svelte',
  'electron',
  'laravel',
  'symfony',
  'django',
  'rails'
]
const BACKEND_FRAMEWORKS = [
  'express',
  'fastify',
  'nestjs',
  'koa',
  'hono',
  'laravel',
  'symfony',
  'django',
  'drf',
  'flask',
  'fastapi',
  'rails',
  'spring-boot',
  'gin',
  'echo',
  'fiber',
  'chi',
  'nextjs',
  'nuxt',
  'sveltekit',
  'remix'
]
const DATABASE_FRAMEWORKS = ['laravel', 'django', 'rails']
const ORMS = ['Prisma', 'TypeORM', 'Sequelize', 'Drizzle', 'Mongoose', 'Knex', 'SQLAlchemy', 'Alembic', 'Doctrine']
const PAGE_FILES = ['.html', '.vue', '.svelte', '.jsx', '.tsx', '.blade.php', '.twig', '.erb', '.astro']
const DATA_PACKAGES = ['pandas', 'numpy', 'polars', 'scikit-learn', 'scipy', 'jupyter', 'matplotlib', 'pyspark', 'dask']
const LLM_PACKAGES = [
  'openai',
  '@anthropic-ai/sdk',
  '@anthropic-ai/claude-agent-sdk',
  '@google/genai',
  '@mistralai/mistralai',
  '@modelcontextprotocol/sdk',
  'ai',
  'langchain',
  '@langchain/core',
  'llamaindex',
  'ollama'
]
const LLM_PYTHON =
  /^\s*["']?(?:openai|anthropic|google-genai|mistralai|langchain|langchain-core|llama-index|litellm|pydantic-ai|dspy|ollama|mcp)(?![\w.-])/m
const PROJECT_MARKERS = {
  claude: ['.claude', 'CLAUDE.md'],
  codex: ['.codex'],
  cursor: ['.cursor', '.cursorrules'],
  gemini: ['.gemini', 'GEMINI.md'],
  opencode: ['.opencode', 'opencode.json', 'opencode.jsonc'],
  copilot: ['.github/copilot-instructions.md', '.github/instructions'],
  devin: ['.devin', '.windsurf', '.windsurfrules'],
  kiro: ['.kiro', '.amazonq'],
  junie: ['.junie'],
  augment: ['.augment', '.augment-guidelines'],
  cline: ['.cline', '.clinerules'],
  continue: ['.continue'],
  trae: ['.trae'],
  zed: ['.zed']
}

const read = (root, rel) => {
  try {
    return readFileSync(path.join(root, rel), 'utf8')
  } catch {
    return ''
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

const hasDependency = (pkg, name) =>
  [pkg?.dependencies, pkg?.devDependencies, pkg?.peerDependencies].some(
    (deps) => deps && Object.prototype.hasOwnProperty.call(deps, name)
  )

const SKRIBLY_ORIGIN = /[:/]skribly\/[^/]+$/i
const SKRIBLY_PLAN = '.docs/plan/agents.md'

function isSkriblyRepository(root, pkg) {
  const names = [pkg?.dependencies, pkg?.devDependencies].flatMap((deps) => Object.keys(deps ?? {}))
  if (names.some((name) => name.startsWith('@skribly/')) || exists(path.join(root, SKRIBLY_PLAN))) return true
  const origin = runSync('git', ['-C', root, 'remote', 'get-url', 'origin'], {
    cwd: root,
    project: root,
    encoding: 'utf8'
  })
  return origin.status === 0 && SKRIBLY_ORIGIN.test(String(origin.stdout).trim())
}

export function projectTags(root, profile = {}, files = listFiles(root)) {
  const stack = detectStack(root, files)
  const frameworks = profile.frameworks || []
  const libraries = stack.projects.flatMap((p) => p.libraries)
  const tags = new Set((profile.stack || []).filter((t) => STACK_TAGS.includes(t)))
  const lower = files.map((f) => f.toLowerCase())
  if (frameworks.some((f) => WEB_FRAMEWORKS.includes(f)) || lower.some((f) => PAGE_FILES.some((e) => f.endsWith(e))))
    tags.add('web')
  if (frameworks.some((f) => BACKEND_FRAMEWORKS.includes(f)) || stack.apiSpecs.length) tags.add('backend')
  if (
    stack.migrations.length ||
    stack.databases.length ||
    libraries.some((l) => ORMS.includes(l)) ||
    frameworks.some((f) => DATABASE_FRAMEWORKS.includes(f))
  )
    tags.add('database')
  if (stack.containers.length) tags.add('docker')
  const pyText = [
    'pyproject.toml',
    ...files.filter((f) => !f.includes('/') && f.startsWith('requirements') && f.endsWith('.txt'))
  ]
    .map((f) => read(root, f).toLowerCase())
    .join('\n')
  if (lower.some((f) => f.endsWith('.ipynb')) || DATA_PACKAGES.some((p) => pyText.includes(p))) tags.add('data')
  let pkg = null
  try {
    pkg = JSON.parse(read(root, 'package.json') || 'null')
  } catch {}
  if (LLM_PACKAGES.some((name) => hasDependency(pkg, name)) || LLM_PYTHON.test(pyText)) tags.add('llm')
  if (isSkriblyRepository(root, pkg)) tags.add('skribly')
  if (hasDependency(pkg, '@skribly/core')) tags.add('skribly-app')
  return { tags: STACK_TAGS.filter((t) => tags.has(t)), stack }
}

export const fits = (skill, tags) => !skill.stacks?.length || skill.stacks.some((t) => tags.includes(t))

export function agentsInUse({ project, env = process.env } = {}) {
  const found = new Map()
  const note = (id, reason) => {
    const target = ALIASES[id] || id
    if (TARGETS.includes(target) && !found.has(target)) found.set(target, reason)
  }
  if (project)
    for (const [id, markers] of Object.entries(PROJECT_MARKERS))
      if (markers.some((m) => exists(path.join(project, m)))) note(id, 'files')
  for (const [id, agent] of Object.entries(AGENTS)) {
    if (agent.bins.some((b) => which(b, env))) note(id, 'command')
    else if (agent.dirs(env).some((d) => existsSync(d))) note(id, 'config')
  }
  for (const e of readRecord(env).entries) for (const t of e.targets) note(t, 'installed')
  return TARGETS.filter((t) => found.has(t)).map((id) => ({ id, reason: found.get(id) }))
}

const list = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [])

export function readSettings(root) {
  const file = path.join(root, SETTINGS_PATH)
  if (!existsSync(file)) return { version: 1, enabled: [], disabled: [] }
  let data
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw fail('error.fileJsonKept', { file: SETTINGS_PATH, reason: error.message })
  }
  return { version: 1, enabled: list(data?.enabled), disabled: list(data?.disabled) }
}

export function insideProject(root, rel) {
  const top = realpathSync(root)
  let at = path.resolve(root, rel)
  if (!at.startsWith(path.resolve(root) + path.sep)) return false
  while (!exists(at)) at = path.dirname(at)
  const real = realpathSync(at)
  return real === top || real.startsWith(top + path.sep)
}

export function writeSettings(root, settings, { dryRun = false } = {}) {
  if (!insideProject(root, SETTINGS_PATH)) throw fail('error.outsideLink', { file: SETTINGS_PATH })
  const clean = {
    version: 1,
    enabled: [...new Set(settings.enabled)].sort(),
    disabled: [...new Set(settings.disabled)].sort()
  }
  const file = path.join(root, SETTINGS_PATH)
  const text = `${JSON.stringify(clean, null, 2)}\n`
  const changed = read(root, SETTINGS_PATH) !== text
  if (changed && !dryRun) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  return { file, changed }
}
