/*
 * The official MCP server of each detected framework (survey gap 18): `init` offers them, and `init --mcp` adds them
 * to the project MCP config of each chosen agent that has one (.mcp.json for Claude Code, .cursor/mcp.json,
 * .vscode/mcp.json for Copilot, .gemini/settings.json for Gemini CLI and Antigravity, [mcp_servers.<name>] in
 * .codex/config.toml), the files `agent-skills mcp-smoke` reads, so the next step is to smoke-test them. A server the
 * person already configured under the same name is never changed; JSON files keep a .bak-agent-skills copy, and every
 * path is checked to stay inside the project. Commands come from each vendor's MCP page, read on 2026-11-19.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { listFiles } from '../../shared/scripts/stack.mjs'
import { insideProject, objectAt, readJsonObject, writeJsonObject } from './json-file.mjs'
import { text } from './lang.mjs'

export const FRAMEWORK_MCP = [
  {
    id: 'nextjs',
    label: 'Next.js',
    name: 'next-devtools',
    npm: ['next'],
    server: { command: 'npx', args: ['-y', 'next-devtools-mcp@latest'] },
    docs: 'https://nextjs.org/docs/app/guides/mcp'
  },
  {
    id: 'angular',
    label: 'Angular',
    name: 'angular-cli',
    npm: ['@angular/core'],
    server: { command: 'npx', args: ['-y', '@angular/cli', 'mcp'] },
    docs: 'https://angular.dev/ai/mcp'
  },
  {
    id: 'svelte',
    label: 'Svelte',
    name: 'svelte',
    npm: ['svelte', '@sveltejs/kit'],
    server: { command: 'npx', args: ['-y', '@sveltejs/mcp'] },
    docs: 'https://svelte.dev/docs/mcp/local-setup'
  },
  {
    id: 'nuxt',
    label: 'Nuxt',
    name: 'nuxt',
    npm: ['nuxt'],
    server: { url: 'https://nuxt.com/mcp' },
    docs: 'https://nuxt.com/docs/4.x/guide/ai/mcp'
  },
  {
    id: 'laravel',
    label: 'Laravel Boost',
    name: 'laravel-boost',
    composer: ['laravel/boost'],
    server: { command: 'php', args: ['artisan', 'boost:mcp'] },
    docs: 'https://laravel.com/docs/12.x/boost'
  },
  {
    id: 'dart',
    label: 'Dart and Flutter',
    name: 'dart',
    files: [/^pubspec\.yaml$/],
    server: { command: 'dart', args: ['mcp-server'] },
    docs: 'https://docs.flutter.dev/ai/mcp-server'
  },
  {
    id: 'go',
    label: 'Go (gopls)',
    name: 'gopls',
    files: [/^go\.mod$/],
    server: { command: 'gopls', args: ['mcp'] },
    docs: 'https://go.dev/gopls/features/mcp'
  },
  {
    id: 'terraform',
    label: 'Terraform',
    name: 'terraform',
    files: [/\.tf$/],
    server: { command: 'docker', args: ['run', '-i', '--rm', 'hashicorp/terraform-mcp-server'] },
    docs: 'https://github.com/hashicorp/terraform-mcp-server'
  }
]

const CONFIGS = {
  claude: { file: '.mcp.json', key: 'mcpServers', entry: (s) => (s.url ? { type: 'http', url: s.url } : { ...s }) },
  cursor: { file: '.cursor/mcp.json', key: 'mcpServers', entry: (s) => (s.url ? { url: s.url } : { ...s }) },
  copilot: {
    file: '.vscode/mcp.json',
    key: 'servers',
    entry: (s) => (s.url ? { type: 'http', url: s.url } : { type: 'stdio', ...s })
  },
  gemini: { file: '.gemini/settings.json', key: 'mcpServers', entry: (s) => (s.url ? { httpUrl: s.url } : { ...s }) },
  codex: { file: '.codex/config.toml', toml: true }
}
CONFIGS.antigravity = CONFIGS.gemini

const json = (root, rel) => {
  try {
    return JSON.parse(readFileSync(path.join(root, rel), 'utf8'))
  } catch {
    return null
  }
}

export function frameworkMcp(root) {
  const pkg = json(root, 'package.json')
  const npm = new Set(Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies, ...pkg?.peerDependencies }))
  const composer = json(root, 'composer.json')
  const php = new Set(Object.keys({ ...composer?.require, ...composer?.['require-dev'] }))
  const files = listFiles(root)
  const out = []
  for (const m of FRAMEWORK_MCP) {
    const because =
      (m.npm || []).find((n) => npm.has(n)) ||
      (m.composer || []).find((n) => php.has(n)) ||
      (m.files || []).map((re) => files.find((f) => re.test(f))).find(Boolean)
    if (because) out.push({ id: m.id, label: m.label, name: m.name, server: m.server, docs: m.docs, because })
  }
  return out
}

const tomlString = (s) => JSON.stringify(String(s))

function tomlTable(name, s) {
  const lines = [`[mcp_servers.${name}]`]
  if (s.url) lines.push(`url = ${tomlString(s.url)}`)
  else lines.push(`command = ${tomlString(s.command)}`, `args = [${s.args.map(tomlString).join(', ')}]`)
  return lines.join('\n')
}

export function addFrameworkMcp(root, offers, targets, { dryRun = false } = {}) {
  const result = []
  const done = new Set()
  for (const target of targets) {
    const config = CONFIGS[target]
    if (!config) {
      result.push({ target, action: 'manual', file: null })
      continue
    }
    if (done.has(config.file)) continue
    done.add(config.file)
    const file = insideProject(root, config.file)
    if (config.toml) {
      const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
      const missing = offers.filter((o) => !new RegExp(`^\\s*\\[mcp_servers\\.("?)${o.name}\\1\\]`, 'm').test(text))
      if (missing.length && !dryRun) {
        mkdirSync(path.dirname(file), { recursive: true })
        const lead = !text ? '' : text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n'
        appendFileSync(file, `${lead}${missing.map((o) => tomlTable(o.name, o.server)).join('\n\n')}\n`)
      }
      result.push({
        target,
        file: config.file,
        added: missing.map((o) => o.name),
        kept: offers.length - missing.length
      })
      continue
    }
    const data = readJsonObject(file)
    const servers = objectAt(data, config.key)
    const added = []
    for (const o of offers)
      if (!Object.prototype.hasOwnProperty.call(servers, o.name)) {
        servers[o.name] = config.entry(o.server)
        added.push(o.name)
      }
    if (added.length && !dryRun) writeJsonObject(file, data)
    result.push({ target, file: config.file, added, kept: offers.length - added.length })
  }
  return result
}

export function formatMcpOffers(offers, written, t = text('en')) {
  if (!offers.length) return []
  const names = offers.map((o) => `${o.label} (${o.name})`).join(', ')
  if (!written) return [t('init.mcpOffered', { names })]
  const files = written.filter((w) => w.file && w.added.length).map((w) => `${w.file} +${w.added.length}`)
  const manual = written.filter((w) => w.action === 'manual').map((w) => w.target)
  return [
    t('init.mcpAdded', {
      names,
      files: files.length ? files.join(', ') : t('init.mcpConfigured'),
      manual: manual.length ? t('init.mcpManual', { list: manual.join(', ') }) : ''
    })
  ]
}
