/*
 * `agent-skills mcp-smoke`: a smoke test of every MCP server a project configures. The servers are read from .mcp.json
 * (Claude Code), .cursor/mcp.json, .gemini/settings.json, .vscode/mcp.json (Copilot), opencode.json and
 * .codex/config.toml ([mcp_servers.<name>] tables), the same server named twice counted once. Each local (stdio)
 * server is started without a shell, with its arguments as an array and the program found by its absolute path
 * (launch.mjs), from the project folder; the smoke test sends initialize, lists the tools (following nextCursor a few
 * pages), calls one tool when one declares readOnlyHint and needs no arguments, then closes stdin and stops the server.
 * Remote (http, sse) servers are listed as skipped: nothing is sent over the network. ${VAR} and ${VAR:-default} in a
 * command, an argument or an env value are taken from the environment. One line per server; exit 1 when one fails.
 * --dry-run prints what would be started; in a repository you did not write, read that first.
 */

import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { prepare } from '../../shared/scripts/launch.mjs'
import { text } from './lang.mjs'

const PROTOCOL = '2025-06-18'
const PAGES = 5

function json(file, say) {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
  } catch {
    return { __error: say('mcp.badJson', { file: path.basename(file) }) }
  }
}

function tomlValue(raw) {
  const v = raw.trim()
  if (v.startsWith("'")) return v.slice(1, v.lastIndexOf("'"))
  if (v.startsWith('"') || v.startsWith('[')) {
    try {
      return JSON.parse(v.replace(/,\s*]$/, ']'))
    } catch {
      return undefined
    }
  }
  if (v.startsWith('{')) {
    const out = {}
    for (const part of v.slice(1, v.lastIndexOf('}')).split(',')) {
      const at = part.indexOf('=')
      if (at < 0) continue
      const key = part.slice(0, at).trim().replace(/^"|"$/g, '')
      const value = tomlValue(part.slice(at + 1))
      if (key && typeof value === 'string') out[key] = value
    }
    return out
  }
  if (v === 'true' || v === 'false') return v === 'true'
  const n = Number(v)
  return Number.isFinite(n) ? n : v
}

export function codexServers(text) {
  const servers = {}
  let current = null
  let sub = null
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      let start = 0
      while (start < line.length && line[start] === '[') start += 1
      let end = line.length
      while (end > start && line[end - 1] === ']') end -= 1
      const name = line.slice(start, end).trim()
      const parts = name.split('.').map((p) => p.trim().replace(/^"|"$/g, ''))
      if (parts[0] === 'mcp_servers' && parts[1]) {
        current = servers[parts[1]] ??= {}
        sub = parts[2] || null
      } else current = null
      continue
    }
    if (!current) continue
    const at = line.indexOf('=')
    if (at < 0) continue
    const key = line.slice(0, at).trim()
    const value = tomlValue(line.slice(at + 1))
    if (sub) (current[sub] ??= {})[key] = value
    else current[key] = value
  }
  return servers
}

export function readServers(project, say = text('en')) {
  const found = []
  const add = (source, name, s) => {
    if (!s || typeof s !== 'object') return
    const url = s.url || s.httpUrl || s.serverUrl
    const type = String(s.type || s.transport || (url ? 'http' : 'stdio')).toLowerCase()
    if (type === 'remote' || type === 'http' || type === 'sse' || type === 'streamable-http' || url) {
      found.push({ name, source, remote: true })
      return
    }
    let command = s.command
    let args = Array.isArray(s.args) ? s.args.map(String) : []
    if (Array.isArray(command)) {
      args = [...command.slice(1).map(String), ...args]
      command = command[0]
    }
    if (typeof command !== 'string' || !command) return
    found.push({ name, source, command, args, env: s.env || s.environment || {}, cwd: s.cwd })
  }
  const sources = [
    ['.mcp.json', (d) => d.mcpServers],
    ['.cursor/mcp.json', (d) => d.mcpServers],
    ['.gemini/settings.json', (d) => d.mcpServers],
    ['.vscode/mcp.json', (d) => d.servers],
    ['opencode.json', (d) => d.mcp]
  ]
  const errors = []
  for (const [rel, pick] of sources) {
    const data = json(path.join(project, rel), say)
    if (!data) continue
    if (data.__error) errors.push({ name: rel, source: rel, error: data.__error })
    else for (const [name, s] of Object.entries(pick(data) ?? {})) add(rel, name, s)
  }
  const toml = path.join(project, '.codex', 'config.toml')
  if (existsSync(toml))
    for (const [name, s] of Object.entries(codexServers(readFileSync(toml, 'utf8')))) add('.codex/config.toml', name, s)
  const seen = new Set()
  const unique = found.filter((s) => {
    const key = JSON.stringify([s.name, s.command ?? '', s.args ?? [], Boolean(s.remote)])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { servers: unique, errors }
}

export function expand(value, env = process.env) {
  const text = String(value)
  let out = ''
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && text[i + 1] === '{') {
      const end = text.indexOf('}', i + 2)
      if (end > 0) {
        const body = text.slice(i + 2, end)
        const at = body.indexOf(':-')
        const name = at >= 0 ? body.slice(0, at) : body
        const fallback = at >= 0 ? body.slice(at + 2) : ''
        out += env[name] ?? fallback
        i = end
        continue
      }
    }
    out += text[i]
  }
  return out
}

function client(child) {
  let buffer = ''
  const waiting = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let at
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (!line.startsWith('{')) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      const done = waiting.get(message.id)
      if (done) {
        waiting.delete(message.id)
        done(message)
      }
    }
  })
  let id = 0
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
  return {
    request: (method, params) =>
      new Promise((resolve, reject) => {
        const n = ++id
        waiting.set(n, (m) =>
          m.error ? reject(new Error(`${method}: ${m.error.message ?? 'error'}`)) : resolve(m.result)
        )
        send({ jsonrpc: '2.0', id: n, method, params })
      }),
    notify: (method, params) => send({ jsonrpc: '2.0', method, ...(params ? { params } : {}) })
  }
}

function stop(child) {
  try {
    child.stdin.end()
  } catch {}
  const kill = setTimeout(() => child.kill('SIGKILL'), 1500)
  kill.unref()
  child.once('exit', () => clearTimeout(kill))
  setTimeout(() => child.kill('SIGTERM'), 300).unref()
}

export async function probe(
  server,
  { project, env = process.env, timeout = 10, call = true, version = '0', say = text('en') } = {}
) {
  const command = expand(server.command, env)
  const args = server.args.map((a) => expand(a, env))
  const serverEnv = { ...env }
  for (const [k, v] of Object.entries(server.env ?? {})) serverEnv[k] = expand(v, env)
  const cwd = server.cwd ? path.resolve(project, expand(server.cwd, env)) : project
  const rel = path.relative(project, cwd)
  if (rel.split(path.sep)[0] === '..' || path.isAbsolute(rel))
    return { ok: false, detail: say('mcp.cwdOutside', { cwd: server.cwd }) }
  let program = command
  if (command.includes('/') || command.includes('\\')) {
    program = path.resolve(project, command)
    const where = path.relative(project, program)
    if (!path.isAbsolute(command) && (where.split(path.sep)[0] === '..' || path.isAbsolute(where)))
      return { ok: false, detail: say('mcp.outside', { command }) }
    if (!existsSync(program)) return { ok: false, detail: say('mcp.notFound', { command }) }
  }
  const plan =
    program === command
      ? prepare(command, args, { env: serverEnv, cwd, project, projectEntries: true })
      : { file: program, args, options: { shell: false } }
  if (plan.error) return { ok: false, detail: plan.error.message }
  const child = spawn(plan.file, plan.args, {
    ...plan.options,
    cwd,
    env: plan.options.env ?? serverEnv,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (d) => {
    stderr = `${stderr}${d}`.slice(-2000)
  })
  let phase = 'start'
  const exited = new Promise((resolve) => {
    child.once('error', (e) => resolve({ error: say('mcp.couldNotStart', { reason: e.code ?? e.message }) }))
    child.once('exit', (code, signal) => resolve({ error: say('mcp.exited', { code: code ?? signal, phase }) }))
  })
  let timer
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ error: say('mcp.timeout', { timeout, phase }) }), timeout * 1000)
  })
  const work = (async () => {
    const rpc = client(child)
    phase = 'initialize'
    const init = await rpc.request('initialize', {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'agent-skills-mcp-smoke', version }
    })
    rpc.notify('notifications/initialized')
    phase = 'tools/list'
    const tools = []
    let cursor
    for (let page = 0; page < PAGES; page++) {
      const result = await rpc.request('tools/list', cursor ? { cursor } : {})
      tools.push(...(result?.tools ?? []))
      cursor = result?.nextCursor
      if (!cursor) break
    }
    const readOnly = tools.find((t) => t?.annotations?.readOnlyHint === true && !(t.inputSchema?.required ?? []).length)
    let called = ''
    let failed = false
    if (call && readOnly) {
      phase = `tools/call ${readOnly.name}`
      const result = await rpc.request('tools/call', { name: readOnly.name, arguments: {} })
      failed = Boolean(result?.isError)
      called = say(failed ? 'mcp.callError' : 'mcp.called', { tool: readOnly.name })
    }
    return { result: { name: init?.serverInfo?.name, tools: tools.length, called, failed } }
  })().catch((e) => ({ error: e.message }))
  const outcome = await Promise.race([work, exited, limit])
  clearTimeout(timer)
  stop(child)
  if (outcome.error) {
    const last = stderr.trim().split('\n').pop()
    return { ok: false, detail: `${outcome.error}${last ? say('mcp.stderr', { line: last.slice(0, 200) }) : ''}` }
  }
  const r = outcome.result
  const toolsText = say(r.tools === 1 ? 'mcp.tool' : 'mcp.tools', { count: r.tools })
  const callText = r.called || say(call ? 'mcp.noReadOnly' : 'mcp.callSkipped')
  return { ok: !r.failed, detail: `${toolsText}, ${callText}` }
}

export async function smoke(
  project,
  { env = process.env, timeout = 10, only, dryRun = false, call = true, version, say = text('en') } = {}
) {
  const root = path.resolve(project)
  const { servers, errors } = readServers(root, say)
  const list = only ? servers.filter((s) => s.name === only) : servers
  const rows = errors.map((e) => ({ status: 'fail', name: e.name, source: e.source, detail: e.error }))
  for (const s of list) {
    if (s.remote) rows.push({ status: 'skip', name: s.name, source: s.source, detail: say('mcp.remote') })
    else if (dryRun)
      rows.push({ status: 'would', name: s.name, source: s.source, detail: [s.command, ...s.args].join(' ') })
    else {
      const r = await probe(s, { project: root, env, timeout, call, version, say })
      rows.push({ status: r.ok ? 'ok' : 'fail', name: s.name, source: s.source, detail: r.detail })
    }
  }
  const width = Math.max(4, ...rows.map((r) => r.name.length))
  const lines = rows.length
    ? rows.map((r) => `${r.status.padEnd(5)} ${r.name.padEnd(width)}  ${r.detail}  [${r.source}]`)
    : [say('mcp.none')]
  return { rows, lines, failed: rows.filter((r) => r.status === 'fail').length }
}
