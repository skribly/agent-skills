#!/usr/bin/env node
/*
 * Scans the agent configuration of a project for risky or stale settings: the MCP server files of Claude Code,
 * Cursor, VS Code, Gemini CLI and Codex, the permission and hook settings of Claude Code, Codex and Gemini CLI, and
 * the size of AGENTS.md, CLAUDE.md and GEMINI.md. Each finding is { severity, file, line, rule, message, fix }; a
 * value that looks like a secret is never printed, only its key and length. Read-only: it never writes a file.
 * Usage: node config-scan.mjs [project] [--json]. Exit 0 with no finding at medium or above, 1 with one, 2 on usage.
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const MCP_FILES = ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.gemini/settings.json', '.roo/mcp.json']
export const CLAUDE_SETTINGS = ['.claude/settings.json', '.claude/settings.local.json']
export const CODEX_FILES = ['.codex/config.toml']
export const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']
export const MAX_INSTRUCTION_LINES = 300
const RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }
const SECRET_KEY = /(token|secret|password|passwd|api[_-]?key|apikey|auth|credential|private[_-]?key|cookie)/i
const REFERENCE = /^(\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|env:|\{env:|op:\/\/|<[^>]+>|\.\.\.|x+|\*+|changeme|your[-_ ])/i
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1)$/i
const PIPE_TO_SHELL = /\b(curl|wget|iwr|invoke-webrequest)\b[^|]*\|\s*(sh|bash|zsh|pwsh|powershell|iex|node|python3?)\b/i

const finding = (severity, file, line, rule, message, fix) => ({ severity, file, line, rule, message, fix })

export function lineOf(text, needle) {
  const index = text.indexOf(needle)
  return index < 0 ? null : text.slice(0, index).split('\n').length
}

export function looksLikeSecret(key, value) {
  if (typeof value !== 'string' || !SECRET_KEY.test(key)) return false
  const v = value.trim().replace(/^Bearer\s+/i, '')
  return v.length >= 8 && !REFERENCE.test(v) && !/\$\{[^}]+\}/.test(v)
}

function serversOf(json) {
  const out = {}
  for (const key of ['mcpServers', 'servers']) {
    const group = json?.[key]
    if (group && typeof group === 'object' && !Array.isArray(group)) Object.assign(out, group)
  }
  return out
}

export function checkMcp(file, text) {
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return [finding('low', file, null, 'mcp-json', 'not valid JSON, so the agent ignores or rejects it', 'fix the syntax')]
  }
  const out = []
  for (const [name, server] of Object.entries(serversOf(json))) {
    if (!server || typeof server !== 'object') continue
    const at = lineOf(text, `"${name}"`)
    for (const group of ['env', 'headers']) {
      for (const [key, value] of Object.entries(server[group] ?? {})) {
        if (looksLikeSecret(key, value)) {
          out.push(
            finding('high', file, lineOf(text, `"${key}"`) ?? at, 'mcp-inline-secret', `server ${name}: ${group}.${key} holds a literal value (${String(value).length} characters)`, 'reference an environment variable instead and rotate the value if it was committed')
          )
        }
      }
    }
    const args = Array.isArray(server.args) ? server.args.map(String) : []
    for (const [index, arg] of args.entries()) {
      if (looksLikeSecret(args[index - 1] ?? '', arg) || /^--?(token|api-key|password)=.{8,}/i.test(arg)) {
        out.push(finding('high', file, at, 'mcp-inline-secret', `server ${name}: an argument holds a literal secret`, 'pass it through env with a variable reference'))
      }
    }
    if (/^(npx|bunx|pnpx|uvx)$/.test(String(server.command ?? ''))) {
      const pkg = args.find((a) => !a.startsWith('-'))
      if (pkg && !/^(@[^/]+\/)?[^@]+@\d/.test(pkg)) {
        out.push(finding('medium', file, at, 'mcp-unpinned', `server ${name}: ${server.command} ${pkg} runs whatever version is newest`, `pin a version, such as ${pkg}@<version>`))
      }
    }
    const url = server.url ?? server.serverUrl ?? server.httpUrl
    if (typeof url === 'string') {
      try {
        const u = new URL(url)
        if (u.protocol === 'http:' && !LOCAL_HOST.test(u.hostname)) {
          out.push(finding('medium', file, at, 'mcp-plain-http', `server ${name}: ${u.host} is reached over plain HTTP`, 'use https'))
        }
      } catch {
        out.push(finding('low', file, at, 'mcp-bad-url', `server ${name}: the URL does not parse`, 'fix the URL'))
      }
    }
  }
  return out
}

export function checkClaudeSettings(file, text) {
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return [finding('low', file, null, 'settings-json', 'not valid JSON', 'fix the syntax')]
  }
  const out = []
  const perms = json.permissions ?? {}
  if (perms.defaultMode === 'bypassPermissions') {
    out.push(finding('high', file, lineOf(text, 'bypassPermissions'), 'bypass-permissions', 'every tool runs without asking', 'remove defaultMode or set it to default'))
  }
  for (const rule of Array.isArray(perms.allow) ? perms.allow : []) {
    if (/^(Bash|Bash\(\*\)|Bash\(:\*\)|\*)$/.test(String(rule))) {
      out.push(finding('high', file, lineOf(text, `"${rule}"`), 'allow-any-command', `allow rule ${rule} lets the agent run any command`, 'allow named commands only, such as Bash(npm test:*)'))
    }
  }
  if (Array.isArray(perms.allow) && perms.allow.length > 0 && !(Array.isArray(perms.deny) && perms.deny.length > 0)) {
    out.push(finding('low', file, lineOf(text, '"allow"'), 'no-deny', 'allow rules without any deny rule', 'deny reading .env files and secrets, such as Read(./.env*)'))
  }
  if (json.enableAllProjectMcpServers === true) {
    out.push(finding('medium', file, lineOf(text, 'enableAllProjectMcpServers'), 'all-project-mcp', 'every MCP server a cloned project lists starts without asking', 'list the trusted ones in enabledMcpjsonServers'))
  }
  const hooks = JSON.stringify(json.hooks ?? {})
  if (PIPE_TO_SHELL.test(hooks)) {
    out.push(finding('high', file, lineOf(text, '"hooks"'), 'hook-remote-code', 'a hook downloads code and runs it', 'commit the script and run the local copy'))
  }
  return out
}

export function checkCodex(file, text) {
  const out = []
  const value = (key) => text.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, 'm'))?.[1]
  if (value('sandbox_mode') === 'danger-full-access') {
    out.push(finding(value('approval_policy') === 'never' ? 'high' : 'medium', file, lineOf(text, 'danger-full-access'), 'codex-full-access', 'the sandbox is off', 'use workspace-write'))
  }
  for (const m of text.matchAll(/^\s*([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/gm)) {
    if (looksLikeSecret(m[1], m[2])) {
      out.push(finding('high', file, lineOf(text, m[0].trim()), 'codex-inline-secret', `${m[1]} holds a literal value (${m[2].length} characters)`, 'use env_vars or an environment variable reference'))
    }
  }
  return out
}

export function checkInstructions(file, text) {
  const lines = text.split('\n').length
  return lines > MAX_INSTRUCTION_LINES
    ? [finding('low', file, null, 'long-instructions', `${lines} lines load into every session`, 'move detail to .docs/ and link it (project-docs skill)')]
    : []
}

export function scan(project) {
  const out = []
  const read = (rel) => {
    const full = path.join(project, rel)
    try {
      return statSync(full).isFile() ? readFileSync(full, 'utf8') : null
    } catch {
      return null
    }
  }
  for (const rel of MCP_FILES) {
    const text = read(rel)
    if (text !== null) out.push(...checkMcp(rel, text))
  }
  for (const rel of [...CLAUDE_SETTINGS, '.gemini/settings.json']) {
    const text = read(rel)
    if (text !== null) out.push(...checkClaudeSettings(rel, text).filter((f) => rel.startsWith('.claude') || f.rule !== 'no-deny'))
  }
  for (const rel of CODEX_FILES) {
    const text = read(rel)
    if (text !== null) out.push(...checkCodex(rel, text))
  }
  const present = INSTRUCTION_FILES.filter((rel) => read(rel) !== null)
  for (const rel of present) out.push(...checkInstructions(rel, read(rel)))
  if (present.length > 0 && !present.includes('AGENTS.md')) {
    out.push(finding('info', present[0], null, 'no-agents-md', 'no AGENTS.md, so agents other than its own vendor see no instructions', 'add a short AGENTS.md and point the vendor file to it'))
  }
  return out.sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.file.localeCompare(b.file))
}

export function format(findings) {
  if (findings.length === 0) return 'agent-config-audit: no finding.'
  return findings
    .map((f) => `[${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}: ${f.message}  -> ${f.fix}`)
    .join('\n')
}

function main(argv) {
  const json = argv.includes('--json')
  const rest = argv.filter((a) => a !== '--json')
  if (rest.length > 1 || rest.some((a) => a.startsWith('-'))) {
    process.stderr.write('usage: node config-scan.mjs [project] [--json]\n')
    process.exit(2)
  }
  const project = path.resolve(rest[0] ?? '.')
  if (!existsSync(project)) {
    process.stderr.write(`no such folder: ${project}\n`)
    process.exit(2)
  }
  const findings = scan(project)
  process.stdout.write(`${json ? JSON.stringify({ findings }, null, 2) : format(findings)}\n`)
  process.exit(findings.some((f) => RANK[f.severity] >= RANK.medium) ? 1 : 0)
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}
if (isMain()) main(process.argv.slice(2))
