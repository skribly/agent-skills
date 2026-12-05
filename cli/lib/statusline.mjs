/*
 * `agent-skills statusline`: one short line for an agent's status bar or a terminal multiplexer, made of the agent,
 * the model, the git branch, the task of .tasks/ whose STATE.md names that branch, and the tokens of the session where
 * the agent exposes them. Claude Code sends its status JSON on standard input (model, workspace, context_window and
 * transcript_path; the tokens come from context_window, else from the usage of the last assistant message in the
 * transcript). Codex keeps its sessions in ~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl: the newest one
 * whose session_meta names this folder gives the last total_token_usage. Other agents get the line without tokens.
 * `statusline install` sets Claude Code's statusLine in the user settings to this command; an existing statusLine
 * that is not ours is kept unless --force. Files are read from their end only, so the line stays fast.
 */

import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { runSync } from '../../shared/scripts/launch.mjs'
import { localTasks } from '../../skills/task/scripts/lib/store.mjs'
import { readJsonObject, writeJsonObject } from './json-file.mjs'
import { claudeHome, homeDir, REPO } from './paths.mjs'
import { text } from './lang.mjs'

const TAIL = 256 * 1024
const MARK = 'statusline --agent'

function slice(file, bytes, fromEnd) {
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size
    const length = Math.min(size, bytes)
    const buffer = Buffer.alloc(length)
    readSync(fd, buffer, 0, length, fromEnd ? size - length : 0)
    return buffer.toString('utf8')
  } catch {
    return ''
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

const tail = (file) => slice(file, TAIL, true)
const head = (file) => slice(file, 64 * 1024, false)

const lines = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))

const parse = (line) => {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

const git = (args, cwd) => {
  const r = runSync('git', args, { cwd, project: cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return r.status === 0 && typeof r.stdout === 'string' ? r.stdout.trim() : ''
}

export function shortTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1000) return `${n} tok`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k tok`
  return `${(n / 1_000_000).toFixed(1)}M tok`
}

const usageTotal = (u) =>
  ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
    .map((k) => Number(u?.[k]) || 0)
    .reduce((a, b) => a + b, 0)

export function claudeTokens(input) {
  const cw = input.context_window
  if (cw && typeof cw === 'object') {
    const total = (Number(cw.total_input_tokens) || 0) + (Number(cw.total_output_tokens) || 0)
    if (total > 0) return { tokens: total, percent: Number(cw.used_percentage) }
    if (cw.current_usage) return { tokens: usageTotal(cw.current_usage), percent: Number(cw.used_percentage) }
  }
  if (typeof input.transcript_path === 'string' && input.transcript_path.endsWith('.jsonl')) {
    const entries = lines(tail(input.transcript_path)).reverse()
    for (const line of entries) {
      const usage = parse(line)?.message?.usage
      if (usage) return { tokens: usageTotal(usage) }
    }
  }
  return {}
}

function newestDirs(dir, depth) {
  if (!existsSync(dir)) return []
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d+$/.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse()
  if (depth === 1) return names.map((n) => path.join(dir, n))
  return names.flatMap((n) => newestDirs(path.join(dir, n), depth - 1))
}

export function codexTokens(cwd, env = process.env) {
  const root = path.join(env.CODEX_HOME || path.join(homeDir(env), '.codex'), 'sessions')
  const days = newestDirs(root, 3).slice(0, 3)
  const files = days
    .flatMap((d) =>
      readdirSync(d)
        .filter((f) => f.startsWith('rollout-') && f.endsWith('.jsonl'))
        .map((f) => path.join(d, f))
    )
    .map((f) => ({ f, t: statSync(f).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 20)
  const real = (p) => {
    try {
      return realpathSync(path.resolve(p))
    } catch {
      return path.resolve(p)
    }
  }
  const here = real(cwd)
  for (const { f } of files) {
    const meta = lines(head(f))
      .map(parse)
      .find((e) => e?.type === 'session_meta')
    if (!meta || real(String(meta.payload?.cwd ?? '')) !== here) continue
    for (const line of lines(tail(f)).reverse()) {
      const total = parse(line)?.payload?.info?.total_token_usage?.total_tokens
      if (Number.isFinite(total)) return { tokens: total }
    }
    return {}
  }
  return {}
}

export function statusLine({ input = {}, agent, model, cwd = process.cwd(), env = process.env } = {}) {
  const dir = input.workspace?.current_dir || input.cwd || cwd
  const name = agent || (input.model || input.session_id ? 'claude' : '')
  const modelName =
    model || input.model?.display_name || input.model?.id || (typeof input.model === 'string' ? input.model : '')
  const root = git(['rev-parse', '--show-toplevel'], dir)
  let branch = root ? git(['branch', '--show-current'], dir) : ''
  if (root && !branch) branch = git(['rev-parse', '--short', 'HEAD'], dir)
  const task = root && branch ? localTasks(root).find((t) => t.branch === branch)?.id : ''
  const usage = name === 'codex' ? codexTokens(root || dir, env) : name === 'claude' ? claudeTokens(input) : {}
  const tokens = Number.isFinite(input.tokens) ? { tokens: input.tokens } : usage
  const percent = Number.isFinite(tokens.percent) ? ` (${Math.round(tokens.percent)}%)` : ''
  const parts = [
    name,
    modelName,
    branch,
    task ? `task ${task}` : '',
    shortTokens(tokens.tokens) + (tokens.tokens ? percent : '')
  ]
  return parts.filter(Boolean).join(' · ')
}

export const statusCommand = (agent = 'claude') =>
  `node "${path.join(REPO, 'cli', 'agent-skills.mjs').split(path.sep).join('/')}" statusline --agent ${agent}`

export function installStatusLine({ env = process.env, force = false, dryRun = false, say = text('en') } = {}) {
  const file = path.join(claudeHome(env), 'settings.json')
  const data = readJsonObject(file)
  const current = data.statusLine
  const command = statusCommand('claude')
  if (current && !String(current.command ?? '').includes(MARK) && !force)
    return {
      file,
      changed: false,
      line: say('status.own', { file })
    }
  if (current?.command === command) return { file, changed: false, line: say('status.already', { file }) }
  data.statusLine = { type: 'command', command, padding: 0 }
  if (!dryRun) writeJsonObject(file, data)
  return { file, changed: true, line: say(dryRun ? 'status.wouldSet' : 'status.set', { file }) }
}
