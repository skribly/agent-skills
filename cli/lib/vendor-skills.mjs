/*
 * Official vendor skills recommended by detected dependency (survey gap 10): when a project uses a technology whose
 * vendor publishes its own agent skills, `init` names that repository with its licence and the command that installs
 * it, instead of agent-skills writing a second copy. Nothing is installed here: the person runs the command, and
 * `agent-skills install <owner/repo>` scans the source first. Repositories too large for that clone (over 5,000 files
 * or 50 MB) are offered through `npx skills add` with the one skill that fits. Each entry was checked on GitHub on
 * 2026-11-19 (Hono and NestJS on 2026-11-21: licence from the repository, not archived); `notes` warns where the
 * licence asks more than MIT.
 * Detection reads the project root only: package.json, composer.json, the Python manifests and a few marker files.
 * The lines around the entries speak the language of `--lang` (cli/lang/<lang>/vendors.json); the entries themselves
 * (labels, licences, notes, commands) stay as written.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { listFiles } from '../../shared/scripts/stack.mjs'
import { text } from './lang.mjs'

export const VENDOR_SKILLS = [
  {
    id: 'nextjs',
    label: 'Next.js',
    repo: 'vercel/next.js',
    licence: 'MIT',
    npm: ['next'],
    large: 'next-dev-loop'
  },
  {
    id: 'react',
    label: 'React',
    repo: 'vercel-labs/agent-skills',
    licence: 'MIT (in each skill; none at repository level)',
    npm: ['react', 'react-dom']
  },
  {
    id: 'react-native',
    label: 'React Native',
    repo: 'callstackincubator/agent-skills',
    licence: 'MIT',
    npm: ['react-native']
  },
  { id: 'expo', label: 'Expo', repo: 'expo/skills', licence: 'MIT', npm: ['expo'] },
  { id: 'hono', label: 'Hono', repo: 'honojs/skills', licence: 'MIT', npm: ['hono'] },
  { id: 'nestjs', label: 'NestJS', repo: 'nestjs/agent-skills', licence: 'MIT', npm: ['@nestjs/core'] },
  { id: 'vue', label: 'Vue', repo: 'vuejs-ai/skills', licence: 'MIT', npm: ['vue'] },
  { id: 'svelte', label: 'Svelte', repo: 'sveltejs/ai-tools', licence: 'MIT', npm: ['svelte', '@sveltejs/kit'] },
  {
    id: 'laravel',
    label: 'Laravel',
    repo: 'laravel/boost',
    licence: 'MIT',
    composer: ['laravel/framework'],
    command: 'composer require laravel/boost --dev && php artisan boost:install'
  },
  {
    id: 'dotnet',
    label: '.NET',
    repo: 'dotnet/skills',
    licence: 'MIT',
    files: [/\.(csproj|fsproj|sln)$/],
    large: true
  },
  {
    id: 'flutter',
    label: 'Flutter',
    repo: 'flutter/agent-plugins',
    licence: 'BSD-3-Clause',
    pubspec: { test: hasFlutterSection }
  },
  { id: 'dart', label: 'Dart', repo: 'dart-lang/skills', licence: 'BSD-3-Clause', files: [/^pubspec\.yaml$/] },
  {
    id: 'terraform',
    label: 'Terraform',
    repo: 'hashicorp/agent-skills',
    licence: 'MPL-2.0',
    files: [/\.tf$/],
    notes: 'file-level copyleft: a changed skill file stays MPL-2.0'
  },
  { id: 'pulumi', label: 'Pulumi', repo: 'pulumi/agent-skills', licence: 'Apache-2.0', files: [/^Pulumi\.ya?ml$/] },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    repo: 'huggingface/skills',
    licence: 'Apache-2.0',
    pypi: ['transformers', 'datasets', 'huggingface-hub', 'diffusers'],
    npm: ['@huggingface/inference', '@huggingface/transformers']
  },
  { id: 'dbt', label: 'dbt', repo: 'dbt-labs/dbt-agent-skills', licence: 'Apache-2.0', files: [/^dbt_project\.yml$/] },
  {
    id: 'supabase',
    label: 'Supabase',
    repo: 'supabase/agent-skills',
    licence: 'MIT',
    npm: ['@supabase/supabase-js', '@supabase/ssr'],
    pypi: ['supabase'],
    files: [/^supabase\/config\.toml$/]
  },
  {
    id: 'neon',
    label: 'Neon',
    repo: 'neondatabase/agent-skills',
    licence: 'Apache-2.0',
    npm: ['@neondatabase/serverless']
  },
  {
    id: 'planetscale',
    label: 'PlanetScale',
    repo: 'planetscale/database-skills',
    licence: 'MIT',
    npm: ['@planetscale/database']
  },
  { id: 'prisma', label: 'Prisma', repo: 'prisma/skills', licence: 'MIT', npm: ['prisma', '@prisma/client'] },
  {
    id: 'mongodb',
    label: 'MongoDB',
    repo: 'mongodb/agent-skills',
    licence: 'Apache-2.0',
    npm: ['mongodb', 'mongoose'],
    pypi: ['pymongo', 'motor']
  },
  { id: 'stripe', label: 'Stripe', repo: 'stripe/ai', licence: 'MIT', npm: ['stripe'], pypi: ['stripe'] },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    repo: 'cloudflare/skills',
    licence: 'Apache-2.0',
    npm: ['wrangler', '@cloudflare/workers-types'],
    files: [/^wrangler\.(toml|jsonc?)$/]
  },
  {
    id: 'firebase',
    label: 'Firebase',
    repo: 'firebase/agent-skills',
    licence: 'Apache-2.0',
    npm: ['firebase', 'firebase-admin'],
    pypi: ['firebase-admin'],
    files: [/^firebase\.json$/]
  },
  {
    id: 'elastic',
    label: 'Elasticsearch',
    repo: 'elastic/agent-skills',
    licence: 'Apache-2.0',
    npm: ['@elastic/elasticsearch'],
    pypi: ['elasticsearch']
  }
]

const read = (root, rel) => {
  try {
    return readFileSync(path.join(root, rel), 'utf8')
  } catch {
    return ''
  }
}
const json = (root, rel) => {
  try {
    return JSON.parse(read(root, rel))
  } catch {
    return null
  }
}

function hasFlutterSection(text) {
  return text.split(/[\n\r\u2028\u2029]/).some((line) => line.trim() === 'flutter:')
}

function signals(root) {
  const pkg = json(root, 'package.json')
  const npm = new Set(Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies, ...pkg?.peerDependencies }))
  const composer = json(root, 'composer.json')
  const php = new Set(Object.keys({ ...composer?.require, ...composer?.['require-dev'] }))
  const py = ['pyproject.toml', 'requirements.txt', 'requirements-dev.txt', 'Pipfile', 'setup.py', 'setup.cfg']
    .map((f) => read(root, f))
    .join('\n')
    .toLowerCase()
  const pyDep = (name) => new RegExp(`(^|[\\s"'\\[,])${name.replace(/[-_]/g, '[-_]')}(?![\\w.-])`, 'm').test(py)
  const files = listFiles(root)
  return { npm, php, pyDep, files, pubspec: read(root, 'pubspec.yaml') }
}

export function installCommand(v, targets = []) {
  if (v.command) return v.command
  if (v.large) return `npx skills add ${v.repo}${typeof v.large === 'string' ? ` --skill ${v.large}` : ''}`
  return `agent-skills install ${v.repo} --target ${targets.length ? targets.join(',') : 'all'} --scope project`
}

export function vendorSkills(root, { targets = [] } = {}) {
  const s = signals(root)
  const out = []
  for (const v of VENDOR_SKILLS) {
    const why =
      (v.npm || []).find((n) => s.npm.has(n)) ||
      (v.composer || []).find((n) => s.php.has(n)) ||
      (v.pypi || []).find((n) => s.pyDep(n)) ||
      (v.pubspec && v.pubspec.test(s.pubspec) ? 'pubspec.yaml (flutter)' : null) ||
      (v.files || []).map((re) => s.files.find((f) => re.test(f))).find(Boolean)
    if (!why) continue
    out.push({
      id: v.id,
      label: v.label,
      repo: v.repo,
      url: `https://github.com/${v.repo}`,
      licence: v.licence,
      because: why,
      install: installCommand(v, targets),
      ...(v.notes ? { notes: v.notes } : {})
    })
  }
  return out
}

export function formatVendorList(list, root, say = text('en')) {
  if (!list.length) return say('vendors.none', { root })
  const out = [say('vendors.title', { root }), '']
  for (const v of list)
    out.push(
      `${v.label}: ${v.url} · ${v.licence} · ${say('vendors.found', { because: v.because })}${v.notes ? ` · ${v.notes}` : ''}`,
      `  ${v.install}`
    )
  return out.join('\n')
}

export function formatVendorSkills(list, say = text('en')) {
  if (!list.length) return []
  return [
    say('vendors.initLine', { list: list.map((v) => `${v.label} ${v.repo} (${v.licence})`).join(', ') }),
    `  ${say('vendors.install', { command: list.length > 1 ? say('vendors.eachCommand') : list[0].install })}`
  ]
}
