/*
 * The docs index of `agent-skills init`: a managed block in the project's AGENTS.md that names each detected
 * framework with its installed version and the docs that match it, so an agent reads the right API instead of the one
 * in its training data (always-on context beats a docs skill an agent may not call; survey gap 9).
 * The version comes from what is installed (node_modules, vendor/composer/installed.json), then from a lock file
 * (package-lock.json, composer.lock, uv.lock, poetry.lock, Gemfile.lock, go.mod), then from the declared range, and
 * the line says which. Docs that ship inside an installed npm package (dist/docs, docs, llms.txt) come first; else
 * the vendor's docs URL for that major version; one line per ecosystem names the local reader (vendor, pydoc, go
 * doc). Only the text between the BEGIN and END markers is ever changed; the rest of AGENTS.md stays as the person
 * wrote it. A project without a detected framework gets no block, and a stale block is removed. Only the project
 * root is read.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const DOCS_INDEX_FILE = 'AGENTS.md'
export const BEGIN = '<!-- BEGIN:agent-skills-docs-index -->'
export const END = '<!-- END:agent-skills-docs-index -->'
const MAX_LINES = 16
const SHIPPED = ['dist/docs', 'docs', 'llms.txt']

const majorOf = (v) => v.split('.')[0]
const minorOf = (v) => v.split('.').slice(0, 2).join('.')
const atLeast = (v, major, minor = 0) => {
  const [a, b] = v.split('.').map(Number)
  return a > major || (a === major && (b || 0) >= minor)
}

export const FRAMEWORKS = [
  { label: 'Next.js', eco: 'npm', pkg: 'next', docs: () => 'https://nextjs.org/docs' },
  {
    label: 'Nuxt',
    eco: 'npm',
    pkg: 'nuxt',
    docs: (v) => (atLeast(v, 3) ? `https://nuxt.com/docs/${majorOf(v)}.x` : 'https://v2.nuxt.com/docs')
  },
  { label: 'SvelteKit', eco: 'npm', pkg: '@sveltejs/kit', docs: () => 'https://svelte.dev/docs/kit' },
  { label: 'Svelte', eco: 'npm', pkg: 'svelte', docs: () => 'https://svelte.dev/docs/svelte' },
  { label: 'Angular', eco: 'npm', pkg: '@angular/core', docs: () => 'https://angular.dev' },
  { label: 'Astro', eco: 'npm', pkg: 'astro', docs: () => 'https://docs.astro.build' },
  { label: 'Remix', eco: 'npm', pkg: '@remix-run/react', docs: () => 'https://remix.run/docs' },
  {
    label: 'React',
    eco: 'npm',
    pkg: 'react',
    docs: (v) => (atLeast(v, 19) ? 'https://react.dev/reference/react' : 'https://18.react.dev')
  },
  {
    label: 'Vue',
    eco: 'npm',
    pkg: 'vue',
    docs: (v) => (atLeast(v, 3) ? 'https://vuejs.org/api/' : 'https://v2.vuejs.org')
  },
  { label: 'Vite', eco: 'npm', pkg: 'vite', docs: () => 'https://vite.dev/guide/' },
  {
    label: 'Express',
    eco: 'npm',
    pkg: 'express',
    docs: (v) => `https://expressjs.com/en/${atLeast(v, 5) ? 5 : 4}x/api.html`
  },
  { label: 'Fastify', eco: 'npm', pkg: 'fastify', docs: () => 'https://fastify.dev/docs/latest/' },
  { label: 'NestJS', eco: 'npm', pkg: '@nestjs/core', docs: () => 'https://docs.nestjs.com' },
  { label: 'Koa', eco: 'npm', pkg: 'koa', docs: () => 'https://koajs.com' },
  { label: 'Hono', eco: 'npm', pkg: 'hono', docs: () => 'https://hono.dev/docs' },
  { label: 'Electron', eco: 'npm', pkg: 'electron', docs: () => 'https://www.electronjs.org/docs/latest' },
  { label: 'Prisma', eco: 'npm', pkg: 'prisma', also: ['@prisma/client'], docs: () => 'https://www.prisma.io/docs' },
  { label: 'Drizzle', eco: 'npm', pkg: 'drizzle-orm', docs: () => 'https://orm.drizzle.team/docs/overview' },
  { label: 'TypeORM', eco: 'npm', pkg: 'typeorm', docs: () => 'https://typeorm.io' },
  { label: 'Vitest', eco: 'npm', pkg: 'vitest', docs: () => 'https://vitest.dev/guide/' },
  { label: 'Jest', eco: 'npm', pkg: 'jest', docs: (v) => `https://jestjs.io/docs/${minorOf(v)}/getting-started` },
  { label: 'Playwright', eco: 'npm', pkg: '@playwright/test', docs: () => 'https://playwright.dev/docs/intro' },
  {
    label: 'Laravel',
    eco: 'composer',
    pkg: 'laravel/framework',
    docs: (v) => `https://laravel.com/docs/${majorOf(v)}.x`
  },
  {
    label: 'Symfony',
    eco: 'composer',
    pkg: 'symfony/framework-bundle',
    docs: (v) => `https://symfony.com/doc/${minorOf(v)}/index.html`
  },
  {
    label: 'PHPUnit',
    eco: 'composer',
    pkg: 'phpunit/phpunit',
    docs: (v) => `https://docs.phpunit.de/en/${minorOf(v)}/`
  },
  { label: 'Django', eco: 'pypi', pkg: 'django', docs: (v) => `https://docs.djangoproject.com/en/${minorOf(v)}/` },
  { label: 'Flask', eco: 'pypi', pkg: 'flask', docs: () => 'https://flask.palletsprojects.com/en/stable/' },
  { label: 'FastAPI', eco: 'pypi', pkg: 'fastapi', docs: () => 'https://fastapi.tiangolo.com' },
  {
    label: 'SQLAlchemy',
    eco: 'pypi',
    pkg: 'sqlalchemy',
    docs: (v) => `https://docs.sqlalchemy.org/en/${minorOf(v).replace('.', '')}/`
  },
  { label: 'pandas', eco: 'pypi', pkg: 'pandas', docs: () => 'https://pandas.pydata.org/docs/' },
  { label: 'pytest', eco: 'pypi', pkg: 'pytest', docs: () => 'https://docs.pytest.org/en/stable/' },
  { label: 'Rails', eco: 'gem', pkg: 'rails', docs: (v) => `https://guides.rubyonrails.org/v${minorOf(v)}/` },
  { label: 'Gin', eco: 'go', pkg: 'github.com/gin-gonic/gin', docs: () => 'https://gin-gonic.com/en/docs/' },
  {
    label: 'Spring Boot',
    eco: 'maven',
    pkg: 'spring-boot',
    docs: (v) =>
      atLeast(v, 3, 3) ? `https://docs.spring.io/spring-boot/${minorOf(v)}/` : 'https://docs.spring.io/spring-boot/'
  }
]

const READERS = {
  composer: 'PHP: the installed source of a package is in `vendor/<vendor>/<package>/`.',
  pypi: 'Python: `python -m pydoc <module>` in the project environment prints the installed API.',
  go: 'Go: `go doc <package>` prints the API of the version in go.mod.'
}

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
const isDir = (p) => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}
const SAFE_VERSION = /^[0-9A-Za-z.+~^<>=*_ |-]{1,40}$/
const clean = (v) => (typeof v === 'string' && SAFE_VERSION.test(v.trim()) ? v.trim() : null)
const exact = (v) =>
  clean(v)
    ?.replace(/^v/, '')
    .match(/^\d+(\.\d+){0,2}([-+][0-9A-Za-z.-]+)?$/)?.[0] || null
const fromRange = (v) => clean(v)?.match(/\d+(\.\d+){0,2}/)?.[0] || null
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

function lockedPypi(root, name) {
  const re = new RegExp(`\\[\\[package\\]\\]\\s*\\nname\\s*=\\s*"${escape(name)}"\\s*\\nversion\\s*=\\s*"([^"]+)"`, 'i')
  return read(root, 'uv.lock').match(re)?.[1] || read(root, 'poetry.lock').match(re)?.[1] || null
}

function declaredPypi(root, name) {
  const text = [read(root, 'pyproject.toml'), read(root, 'requirements.txt'), read(root, 'Pipfile')].join('\n')
  const m = text.match(
    new RegExp(
      `(?:^|["'\\s,\\[])${escape(name).replace(/\\-|_/g, '[-_]')}(?![\\w.-])\\s*(?:\\[[^\\]]*\\])?\\s*(==|>=|~=|\\^|=)?\\s*"?([0-9][^"',;\\s\\]]*)?`,
      'im'
    )
  )
  if (!m) return null
  return { pinned: m[1] === '==' && m[2] ? m[2] : null, range: m[2] ? `${m[1] || ''}${m[2]}` : '*' }
}

export function findVersion(root, fw) {
  const names = [fw.pkg, ...(fw.also || [])]
  if (fw.eco === 'npm') {
    const pkg = json(root, 'package.json')
    if (!pkg) return null
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }
    const name = names.find((n) => Object.prototype.hasOwnProperty.call(deps, n))
    if (!name) return null
    const installed = exact(json(root, `node_modules/${name}/package.json`)?.version)
    if (installed) return { name, version: installed, source: 'installed' }
    const locked = exact(json(root, 'package-lock.json')?.packages?.[`node_modules/${name}`]?.version)
    if (locked) return { name, version: locked, source: 'locked' }
    const range = clean(deps[name])
    return { name, version: fromRange(range), source: 'declared', range }
  }
  if (fw.eco === 'composer') {
    const composer = json(root, 'composer.json')
    const req = { ...composer?.require, ...composer?.['require-dev'] }
    if (!composer || !Object.prototype.hasOwnProperty.call(req, fw.pkg)) return null
    const fromList = (list) => exact((Array.isArray(list) ? list : []).find((p) => p?.name === fw.pkg)?.version)
    const installedJson = json(root, 'vendor/composer/installed.json')
    const installed = fromList(installedJson?.packages || installedJson)
    if (installed) return { name: fw.pkg, version: installed, source: 'installed' }
    const lock = json(root, 'composer.lock')
    const locked = fromList([...(lock?.packages || []), ...(lock?.['packages-dev'] || [])])
    if (locked) return { name: fw.pkg, version: locked, source: 'locked' }
    const range = clean(req[fw.pkg])
    return { name: fw.pkg, version: fromRange(range), source: 'declared', range }
  }
  if (fw.eco === 'pypi') {
    const declared = declaredPypi(root, fw.pkg)
    const locked = exact(lockedPypi(root, fw.pkg))
    if (locked) return { name: fw.pkg, version: locked, source: 'locked' }
    if (!declared) return null
    if (exact(declared.pinned)) return { name: fw.pkg, version: exact(declared.pinned), source: 'locked' }
    const range = clean(declared.range)
    return { name: fw.pkg, version: fromRange(range), source: 'declared', range }
  }
  if (fw.eco === 'gem') {
    if (!new RegExp(`gem\\s+['"]${escape(fw.pkg)}['"]`).test(read(root, 'Gemfile'))) return null
    const locked = exact(read(root, 'Gemfile.lock').match(new RegExp(`^ {4}${escape(fw.pkg)} \\(([^)]+)\\)`, 'm'))?.[1])
    return locked
      ? { name: fw.pkg, version: locked, source: 'locked' }
      : { name: fw.pkg, version: null, source: 'declared', range: '*' }
  }
  if (fw.eco === 'go') {
    const v = read(root, 'go.mod').match(new RegExp(`^\\s*(?:require\\s+)?${escape(fw.pkg)}\\s+(v[^\\s]+)`, 'm'))?.[1]
    return v ? { name: fw.pkg, version: exact(v), source: 'locked' } : null
  }
  if (fw.eco === 'maven') {
    const build = read(root, 'pom.xml') + read(root, 'build.gradle.kts') + read(root, 'build.gradle')
    if (!/spring-boot|org\.springframework\.boot/.test(build)) return null
    const v =
      build.match(/<artifactId>spring-boot-starter-parent<\/artifactId>\s*<version>([^<]+)<\/version>/)?.[1] ||
      build.match(/id\s*\(?\s*["']org\.springframework\.boot["']\s*\)?\s*version\s*["']([^"']+)["']/)?.[1]
    return { name: fw.pkg, version: exact(v), source: 'declared', range: clean(v) || '*' }
  }
  return null
}

function shippedDocs(root, name) {
  const dir = path.join(root, 'node_modules', ...name.split('/'))
  if (!isDir(dir)) return null
  for (const rel of SHIPPED) {
    const at = path.join(dir, ...rel.split('/'))
    if (rel.endsWith('.txt') ? existsSync(at) : isDir(at) && readdirSync(at).length)
      return `node_modules/${name}/${rel}${rel.endsWith('.txt') ? '' : '/'}`
  }
  return null
}

export function docsEntries(root) {
  const out = []
  for (const fw of FRAMEWORKS) {
    const found = findVersion(root, fw)
    if (!found) continue
    const v = found.version
    const shipped = fw.eco === 'npm' && found.source === 'installed' ? shippedDocs(root, found.name) : null
    out.push({
      label: fw.label,
      package: found.name,
      version: v,
      source: found.source,
      range: found.range || null,
      shipped,
      url: v ? fw.docs(v) : fw.docs('0'),
      eco: fw.eco
    })
    if (out.length >= MAX_LINES) break
  }
  return out
}

export function entryLine(e) {
  const version = !e.version
    ? ' (version not pinned)'
    : e.source === 'declared'
      ? ` (declared ${e.range})`
      : ` ${e.version}${e.source === 'locked' ? ' (locked)' : ''}`
  const where = e.shipped ? `\`${e.shipped}\` (ships with the package), else ${e.url}` : e.url
  return `- ${e.label}${version}: ${where}`
}

export function renderBlock(entries, eol = '\n') {
  const readers = [...new Set(entries.map((e) => READERS[e.eco]).filter(Boolean))]
  return [
    BEGIN,
    '',
    '## Framework docs for the installed versions',
    '',
    'Your training data may predate these versions. Before you write against a framework API, read its docs below;',
    'they match the version this project uses. Where the line says "declared", install first or read the lock file.',
    '',
    ...entries.map(entryLine),
    ...readers.flatMap((line) => ['', line]),
    '',
    'Written by `agent-skills init`; run it again after an upgrade. Text outside these markers is yours.',
    '',
    END
  ].join(eol)
}

function dropFinalNewlines(text) {
  let end = text.length
  while (end > 0 && text[end - 1] === '\n') {
    end -= 1
    if (end > 0 && text[end - 1] === '\r') end -= 1
  }
  return text.slice(0, end)
}

export function applyBlock(text, entries) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const start = text.indexOf(BEGIN)
  const stop = start === -1 ? -1 : text.indexOf(END, start)
  const has = start !== -1 && stop !== -1
  if (!entries.length) {
    if (!has) return text
    const before = dropFinalNewlines(text.slice(0, start))
    const after = dropFinalNewlines(text.slice(stop + END.length).replace(/^(\r?\n)+/, ''))
    return [before, after].filter(Boolean).join(`${eol}${eol}`) + (before || after ? eol : '')
  }
  const block = renderBlock(entries, eol)
  if (has) return text.slice(0, start) + block + text.slice(stop + END.length)
  if (!text.trim()) return `# Agent instructions${eol}${eol}${block}${eol}`
  return `${dropFinalNewlines(text)}${eol}${eol}${block}${eol}`
}

export function writeDocsIndex(root, { dryRun = false } = {}) {
  const entries = docsEntries(root)
  const file = path.join(root, DOCS_INDEX_FILE)
  const exists = existsSync(file)
  const before = exists ? readFileSync(file, 'utf8') : ''
  const after = applyBlock(before, entries)
  const action =
    after === before
      ? 'kept'
      : !exists
        ? 'created'
        : !entries.length
          ? 'removed'
          : before.includes(BEGIN)
            ? 'updated'
            : 'added'
  if (action !== 'kept' && !dryRun) writeFileSync(file, after)
  return { file, action, entries }
}
