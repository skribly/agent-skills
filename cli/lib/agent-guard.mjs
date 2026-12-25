/*
 * Installs, removes and reports the agent-skills delete guard of a project (`agent-skills hooks install --agent-guard`).
 * The guard (shared/scripts/delete-guard.mjs with the launch.mjs it imports) is copied into .agents/hooks/, and each
 * agent's own hook file points at that one copy, in the format that agent documents (read from the vendor pages on
 * 2026-11-19, see .docs/reference/agent-tooling.md): Claude Code a PreToolUse hook in .claude/settings.json with
 * `onFailure: "block"`, Codex a PreToolUse hook in .codex/hooks.json, Antigravity CLI a named PreToolUse group for
 * `run_command` in .agents/hooks.json, Gemini CLI (legacy) a BeforeTool hook in .gemini/settings.json, Cursor a
 * beforeShellExecution hook in .cursor/hooks.json with `failClosed: true`, GitHub Copilot a preToolUse hook in
 * .github/hooks/, Devin a PreToolUse hook for `exec` in .devin/hooks.v1.json (events at the top level), Kiro its own
 * file in .kiro/hooks/, Augment a PreToolUse hook in .augment/settings.json, Cline an executable PreToolUse script in
 * .clinerules/hooks/, OpenCode a plugin in .opencode/plugins/. Entries are recognised by the guard's file name, so a
 * second install updates them and an uninstall removes only them; the person's own hooks stay, and a file of the
 * person's own at one of our dedicated paths is left alone with a note. `guardWarnings` tells `doctor` where a wired
 * guard does not run: OpenCode older than 1.18.29 (it does not load the plugin form), and Claude Code on Windows
 * without Git Bash, where the hook command runs in PowerShell, cannot expand ${CLAUDE_PROJECT_DIR:-.} and so fails
 * and blocks every shell command (onFailure "block").
 * The test guard (`agent-skills hooks install --test-guard`, shared/scripts/test-guard.mjs copied to
 * .agents/hooks/test-guard.mjs) is wired the same way, beside the delete guard, for the agents whose hook sees a file
 * edit before it happens: Claude Code (PreToolUse on Edit, MultiEdit, Write and the shell tools), Codex (PreToolUse on
 * Bash and apply_patch), Gemini CLI (BeforeTool on replace, write_file and run_shell_command) and GitHub Copilot
 * (preToolUse, every tool, in .github/hooks/agent-skills-test-guard.json). `testGuardStatus` also names the agents it
 * cannot run for, whose documented hooks see only shell commands or no tool input at all.
 * The portable guard (`agent-skills hooks install --portable-guard`, shared/scripts/guard.mjs copied to
 * .agents/hooks/guard.mjs) is wired the same way for Claude Code, Codex, Gemini CLI and Cursor. It denies with exit 2
 * a commit or push straight to main that is not a merge from develop, a force push, an AI trailer, a secret in a
 * tracked file, rm -rf outside the repository, and edits to .git/hooks or agent settings files; a push to develop
 * passes. The plugin hooks file stays empty until the owner has read this guard (ADR 0005).
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { codexHook } from './codex-hook.mjs'
import { insideProject, objectAt, readJsonObject, writeJsonObject } from './json-file.mjs'
import { runSync } from '../../shared/scripts/launch.mjs'
import { REPO } from './paths.mjs'
import { text } from './lang.mjs'

const MARK = 'delete-guard.mjs'
const GUARD = '.agents/hooks/delete-guard.mjs'
const TEST_GUARD = '.agents/hooks/test-guard.mjs'
const TEST_NAME = 'agent-skills-test-guard'
const PORTABLE_GUARD = '.agents/hooks/guard.mjs'
const PORTABLE_NAME = 'agent-skills-portable-guard'
const COPIES = [
  ['shared/scripts/delete-guard.mjs', GUARD],
  ['shared/scripts/launch.mjs', '.agents/hooks/launch.mjs']
]
const PLUGIN = ['cli/hooks/opencode-guard.js', '.opencode/plugins/agent-skills-delete-guard.js']
const NAME = 'agent-skills-delete-guard'
const runOf =
  (file) =>
  (agent, dir = '') =>
    `node ${dir ? `"${dir}/${file}"` : file} --agent ${agent}`
const run = runOf(GUARD)
const testRun = runOf(TEST_GUARD)
const portableRun = runOf(PORTABLE_GUARD)
const TIMEOUT = 15

export const GUARD_AGENTS = [
  'claude',
  'codex',
  'antigravity',
  'gemini',
  'opencode',
  'cursor',
  'copilot',
  'devin',
  'kiro',
  'augment',
  'cline'
]
export const DEFAULT_GUARD_AGENTS = ['claude', 'codex', 'antigravity', 'gemini', 'opencode']

const CLINE_SCRIPT = `#!/bin/sh
# agent-skills delete guard for Cline, written by \`agent-skills hooks install --agent-guard\`; it runs
# .agents/hooks/${MARK} and, when that cannot run, cancels the tool call (fail closed).
here=$(dirname "$0")
node "$here/../../${GUARD}" --agent cline ||
  printf '%s\\n' '{"cancel": true, "errorMessage": "agent-skills delete guard: the guard could not run. Ask the person to confirm the command or to run it themselves."}'
`

export const WIRING = {
  claude: {
    file: '.claude/settings.json',
    event: 'PreToolUse',
    entry: {
      matcher: 'Bash|PowerShell',
      hooks: [
        {
          type: 'command',
          command: run('claude', '${CLAUDE_PROJECT_DIR:-.}'),
          timeout: TIMEOUT,
          onFailure: 'block'
        }
      ]
    },
    answer: 'asks the person; a failed hook blocks'
  },
  codex: {
    file: '.codex/hooks.json',
    event: 'PreToolUse',
    entry: { matcher: 'Bash', hooks: [{ type: 'command', ...codexHook(GUARD), timeout: TIMEOUT }] },
    answer: 'blocks with exit 2 and the reason',
    hint: 'Codex runs a project hook only in a trusted project and only after you approve it in /hooks; approve it again after every change to .codex/hooks.json.'
  },
  antigravity: {
    file: '.agents/hooks.json',
    shape: 'group',
    entry: {
      enabled: true,
      PreToolUse: [
        { matcher: 'run_command', hooks: [{ type: 'command', command: run('antigravity'), timeout: TIMEOUT }] }
      ]
    },
    answer: 'asks the person (decision "ask")'
  },
  gemini: {
    file: '.gemini/settings.json',
    event: 'BeforeTool',
    entry: {
      matcher: 'run_shell_command',
      hooks: [
        {
          name: NAME,
          type: 'command',
          command: run('gemini', '$GEMINI_PROJECT_DIR'),
          timeout: TIMEOUT * 1000
        }
      ]
    },
    answer: 'blocks with exit 2 and the reason',
    hint: 'Gemini CLI is legacy (Antigravity CLI replaced it); wire Antigravity with --agents antigravity.'
  },
  cursor: {
    file: '.cursor/hooks.json',
    event: 'beforeShellExecution',
    version: 1,
    entry: { command: run('cursor'), timeout: TIMEOUT, failClosed: true },
    answer: 'asks the person; a failed hook blocks'
  },
  copilot: {
    file: '.github/hooks/agent-skills-delete-guard.json',
    event: 'preToolUse',
    version: 1,
    entry: { type: 'command', bash: run('copilot'), powershell: run('copilot'), cwd: '.', timeoutSec: TIMEOUT },
    answer: 'asks the person (the cloud agent and autopilot deny)'
  },
  devin: {
    file: '.devin/hooks.v1.json',
    event: 'PreToolUse',
    shape: 'root',
    entry: {
      matcher: 'exec',
      hooks: [{ type: 'command', command: run('devin', '${DEVIN_PROJECT_DIR:-.}'), timeout: TIMEOUT }]
    },
    answer: 'blocks with decision "block", exit 2 and the reason'
  },
  kiro: {
    file: `.kiro/hooks/${NAME}.json`,
    shape: 'file',
    content: () =>
      `${JSON.stringify(
        {
          version: 'v1',
          hooks: [
            {
              name: NAME,
              trigger: 'PreToolUse',
              matcher: 'shell',
              action: { type: 'command', command: run('kiro') },
              timeout: TIMEOUT,
              enabled: true
            }
          ]
        },
        null,
        2
      )}\n`,
    answer: 'blocks with exit 2 and the reason'
  },
  augment: {
    file: '.augment/settings.json',
    event: 'PreToolUse',
    entry: {
      matcher: 'bash|launch-process',
      hooks: [{ type: 'command', command: run('augment', '${AUGMENT_PROJECT_DIR:-.}'), timeout: TIMEOUT * 1000 }]
    },
    answer: 'blocks with exit 2 and the reason',
    hint: 'Augment lets the tool run when a hook times out or crashes; keep node on the PATH.'
  },
  cline: {
    file: '.clinerules/hooks/PreToolUse',
    shape: 'file',
    mode: 0o755,
    content: () => CLINE_SCRIPT,
    answer: 'cancels the tool call with the reason',
    hint: 'Cline runs hooks on macOS and Linux once Hooks is on in its settings (Features).'
  }
}

export const TEST_GUARD_AGENTS = ['claude', 'codex', 'gemini', 'copilot']
export const DEFAULT_TEST_GUARD_AGENTS = ['claude', 'codex', 'gemini']

export const TEST_WIRING = {
  claude: {
    file: '.claude/settings.json',
    event: 'PreToolUse',
    entry: {
      matcher: 'Edit|MultiEdit|Write|Bash|PowerShell',
      hooks: [
        {
          type: 'command',
          command: testRun('claude', '${CLAUDE_PROJECT_DIR:-.}'),
          timeout: TIMEOUT,
          onFailure: 'block'
        }
      ]
    },
    answer: 'asks the person; a failed hook blocks'
  },
  codex: {
    file: '.codex/hooks.json',
    event: 'PreToolUse',
    entry: { matcher: 'Bash|apply_patch', hooks: [{ type: 'command', ...codexHook(TEST_GUARD), timeout: TIMEOUT }] },
    answer: 'blocks with exit 2 and the reason',
    hint: `${WIRING.codex.hint} File edits are checked where Codex sends apply_patch to PreToolUse; shell commands always.`
  },
  gemini: {
    file: '.gemini/settings.json',
    event: 'BeforeTool',
    entry: {
      matcher: 'replace|write_file|run_shell_command',
      hooks: [
        {
          name: TEST_NAME,
          type: 'command',
          command: testRun('gemini', '$GEMINI_PROJECT_DIR'),
          timeout: TIMEOUT * 1000
        }
      ]
    },
    answer: 'blocks with exit 2 and the reason',
    hint: WIRING.gemini.hint
  },
  copilot: {
    file: `.github/hooks/${TEST_NAME}.json`,
    event: 'preToolUse',
    version: 1,
    entry: {
      type: 'command',
      bash: testRun('copilot'),
      powershell: testRun('copilot'),
      cwd: '.',
      timeoutSec: TIMEOUT
    },
    answer: 'asks the person (the cloud agent and autopilot deny)'
  }
}

export const PORTABLE_GUARD_AGENTS = ['claude', 'codex', 'gemini', 'cursor']
export const DEFAULT_PORTABLE_GUARD_AGENTS = ['claude', 'codex', 'gemini', 'cursor']

export const PORTABLE_WIRING = {
  claude: {
    file: '.claude/settings.json',
    event: 'PreToolUse',
    entry: {
      matcher: 'Edit|MultiEdit|Write|Bash|PowerShell',
      hooks: [
        {
          type: 'command',
          command: portableRun('claude', '${CLAUDE_PROJECT_DIR:-.}'),
          timeout: TIMEOUT,
          onFailure: 'block'
        }
      ]
    },
    answer: 'asks the person; a failed hook blocks'
  },
  codex: {
    file: '.codex/hooks.json',
    event: 'PreToolUse',
    entry: {
      matcher: 'Bash|apply_patch',
      hooks: [{ type: 'command', ...codexHook(PORTABLE_GUARD), timeout: TIMEOUT }]
    },
    answer: 'blocks with exit 2 and the reason',
    hint: WIRING.codex.hint
  },
  gemini: {
    file: '.gemini/settings.json',
    event: 'BeforeTool',
    entry: {
      matcher: 'replace|write_file|run_shell_command',
      hooks: [
        {
          name: PORTABLE_NAME,
          type: 'command',
          command: portableRun('gemini', '$GEMINI_PROJECT_DIR'),
          timeout: TIMEOUT * 1000
        }
      ]
    },
    answer: 'blocks with exit 2 and the reason',
    hint: WIRING.gemini.hint
  },
  cursor: {
    file: '.cursor/hooks.json',
    event: 'preToolUse',
    version: 1,
    entry: { command: portableRun('cursor'), timeout: TIMEOUT, failClosed: true },
    answer: 'asks the person; a failed hook blocks'
  }
}

const DELETE_KIND = {
  mark: MARK,
  guard: GUARD,
  source: 'shared/scripts/delete-guard.mjs',
  copies: COPIES,
  plugin: PLUGIN,
  name: NAME,
  run,
  wiring: WIRING,
  agents: GUARD_AGENTS,
  none: 'guard.none',
  status: 'guard.status',
  outdated: 'outdated (run hooks install --agent-guard again)'
}

const TEST_KIND = {
  mark: 'test-guard.mjs',
  guard: TEST_GUARD,
  source: 'shared/scripts/test-guard.mjs',
  copies: [['shared/scripts/test-guard.mjs', TEST_GUARD]],
  plugin: null,
  name: TEST_NAME,
  run: testRun,
  wiring: TEST_WIRING,
  agents: TEST_GUARD_AGENTS,
  none: 'testGuard.none',
  status: 'testGuard.status',
  outdated: 'outdated (run hooks install --test-guard again)'
}

const PORTABLE_KIND = {
  mark: 'hooks/guard.mjs',
  guard: PORTABLE_GUARD,
  source: 'shared/scripts/guard.mjs',
  copies: [['shared/scripts/guard.mjs', PORTABLE_GUARD]],
  plugin: null,
  name: PORTABLE_NAME,
  run: portableRun,
  wiring: PORTABLE_WIRING,
  agents: PORTABLE_GUARD_AGENTS,
  none: 'portableGuard.none',
  status: 'portableGuard.status',
  outdated: 'outdated (run hooks install --portable-guard again)'
}

const ownedBy = (kind) => (entry) => JSON.stringify(entry ?? null).includes(kind.mark)
const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a, 'utf8') === readFileSync(b, 'utf8')
const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null)

function agentsOf(value, known, fallback) {
  if (!value) return fallback
  const list = String(value)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (list.includes('all')) return known
  const bad = list.filter((a) => !known.includes(a))
  if (bad.length) throw new Error(`no hook support known for: ${bad.join(', ')} (known: ${known.join(', ')})`)
  return list
}

export const guardAgents = (value) => agentsOf(value, GUARD_AGENTS, DEFAULT_GUARD_AGENTS)
export const testGuardAgents = (value) => agentsOf(value, TEST_GUARD_AGENTS, DEFAULT_TEST_GUARD_AGENTS)
export const portableGuardAgents = (value) => agentsOf(value, PORTABLE_GUARD_AGENTS, DEFAULT_PORTABLE_GUARD_AGENTS)

const listOf = (w, data) => (w.shape === 'root' ? data : objectAt(data, 'hooks'))

function wireFile(kind, project, agent, w, dryRun, say) {
  const file = insideProject(project, w.file)
  const now = readText(file)
  const content = w.content()
  if (now !== null && !now.includes(kind.mark))
    return say('guard.ownFile', { agent, file: w.file, run: kind.run(agent) })
  const changed = now !== content
  if (changed && !dryRun) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  if (w.mode && !dryRun) chmodSync(file, w.mode)
  return `${say(wiredKey(changed, dryRun))} ${agent}: ${w.file} (${w.answer})`
}

const wiredKey = (changed, dryRun) => (changed ? (dryRun ? 'guard.wouldWire' : 'guard.wired') : 'guard.alreadyWired')

function wire(kind, project, agent, dryRun, say) {
  const w = kind.wiring[agent]
  if (w.shape === 'file') return wireFile(kind, project, agent, w, dryRun, say)
  const file = insideProject(project, w.file)
  const data = readJsonObject(file)
  if (w.shape === 'group') {
    const before = JSON.stringify(data[kind.name])
    data[kind.name] = structuredClone(w.entry)
    const changed = before !== JSON.stringify(w.entry)
    if (changed && !dryRun) writeJsonObject(file, data)
    return `${say(wiredKey(changed, dryRun))} ${agent}: ${w.file} (${kind.name}, PreToolUse, ${w.answer})`
  }
  if (w.version && data.version === undefined) data.version = w.version
  const hooks = listOf(w, data)
  const list = Array.isArray(hooks[w.event]) ? hooks[w.event] : []
  const at = list.findIndex(ownedBy(kind))
  const before = JSON.stringify(list[at])
  if (at >= 0) list[at] = structuredClone(w.entry)
  else list.push(structuredClone(w.entry))
  hooks[w.event] = list
  const changed = at < 0 || before !== JSON.stringify(w.entry)
  if (changed && !dryRun) writeJsonObject(file, data)
  return `${say(wiredKey(changed, dryRun))} ${agent}: ${w.file} (${w.event}, ${w.answer})`
}

function removeOrWrite(file, data, dryRun) {
  if (dryRun) return
  if (Object.keys(data).length) writeJsonObject(file, data)
  else rmSync(file)
}

function unwire(kind, project, agent, dryRun, say) {
  const w = kind.wiring[agent]
  const ours = ownedBy(kind)
  const file = insideProject(project, w.file)
  if (!existsSync(file)) return null
  const done = say(dryRun ? 'guard.wouldUnwire' : 'guard.unwired', { agent, file: w.file })
  if (w.shape === 'file') {
    if (!readFileSync(file, 'utf8').includes(kind.mark)) return null
    if (!dryRun) rmSync(file)
    return done
  }
  const data = readJsonObject(file)
  if (w.shape === 'group') {
    if (!ours(data[kind.name])) return null
    delete data[kind.name]
    removeOrWrite(file, data, dryRun)
    return done
  }
  const hooks = w.shape === 'root' ? data : data.hooks
  const list = hooks?.[w.event]
  if (!Array.isArray(list) || !list.some(ours)) return null
  const kept = list.filter((e) => !ours(e))
  if (kept.length) hooks[w.event] = kept
  else delete hooks[w.event]
  if (w.shape !== 'root' && !Object.keys(data.hooks).length) delete data.hooks
  if (w.version && Object.keys(data).length === 1 && data.version === w.version) delete data.version
  removeOrWrite(file, data, dryRun)
  return done
}

function install(kind, project, { agents, dryRun = false, say = text('en') } = {}) {
  const lines = []
  const plugin = kind.plugin && agents.includes('opencode') ? [kind.plugin] : []
  for (const [source, target] of [...kind.copies, ...plugin]) {
    const file = insideProject(project, target)
    const from = path.join(REPO, source)
    if (same(from, file)) continue
    if (!dryRun) {
      mkdirSync(path.dirname(file), { recursive: true })
      copyFileSync(from, file)
    }
    lines.push(say(dryRun ? 'guard.wouldCopy' : 'guard.copied', { file: target }))
  }
  for (const agent of agents) {
    if (agent === 'opencode' && kind.plugin) {
      lines.push(
        `${say(dryRun ? 'guard.wouldWire' : 'guard.wired')} opencode: ${kind.plugin[1]} (${say('guard.plugin')})`
      )
      continue
    }
    lines.push(wire(kind, project, agent, dryRun, say))
    if (kind.wiring[agent].hint) lines.push(`  ${say('guard.note', { hint: kind.wiring[agent].hint })}`)
  }
  lines.push(say('guard.commit', { dir: `${kind.guard.split('/').slice(0, 2).join('/')}/` }))
  return { lines }
}

function uninstall(kind, project, { agents = kind.agents, dryRun = false, say = text('en') } = {}) {
  const lines = []
  for (const agent of agents) {
    if (agent === 'opencode' && kind.plugin) continue
    const line = unwire(kind, project, agent, dryRun, say)
    if (line) lines.push(line)
  }
  const plugin = kind.plugin && agents.includes('opencode') ? [kind.plugin[1]] : []
  const files = [...plugin, ...kind.copies.map((c) => c[1])]
  const keepGuard = kind.agents.some((a) => !agents.includes(a) && guardWired(kind, project, a))
  for (const target of files) {
    if (keepGuard && target !== kind.plugin?.[1]) continue
    const file = insideProject(project, target)
    if (!existsSync(file)) continue
    if (!dryRun) rmSync(file)
    lines.push(say(dryRun ? 'guard.wouldRemove' : 'guard.removed', { file: target }))
  }
  if (!lines.length) lines.push(say(kind.none))
  return { lines }
}

export const installGuard = (project, { agents = DEFAULT_GUARD_AGENTS, ...rest } = {}) =>
  install(DELETE_KIND, project, { agents, ...rest })
export const uninstallGuard = (project, options) => uninstall(DELETE_KIND, project, options)
export const installTestGuard = (project, { agents = DEFAULT_TEST_GUARD_AGENTS, ...rest } = {}) =>
  install(TEST_KIND, project, { agents, ...rest })
export const uninstallTestGuard = (project, options) => uninstall(TEST_KIND, project, options)
export const installPortableGuard = (project, { agents = DEFAULT_PORTABLE_GUARD_AGENTS, ...rest } = {}) =>
  install(PORTABLE_KIND, project, { agents, ...rest })
export const uninstallPortableGuard = (project, options) => uninstall(PORTABLE_KIND, project, options)

function guardWired(kind, project, agent) {
  try {
    if (agent === 'opencode' && kind.plugin) return existsSync(insideProject(project, kind.plugin[1]))
    const w = kind.wiring[agent]
    if (!w) return false
    const ours = ownedBy(kind)
    const file = insideProject(project, w.file)
    if (w.shape === 'file') return Boolean(readText(file)?.includes(kind.mark))
    const data = readJsonObject(file)
    if (w.shape === 'group') return ours(data[kind.name])
    const list = (w.shape === 'root' ? data : data.hooks)?.[w.event]
    return Array.isArray(list) && list.some(ours)
  } catch {
    return false
  }
}

function status(kind, project) {
  const file = path.join(path.resolve(project), kind.guard)
  const copy = !existsSync(file) ? 'missing' : same(path.join(REPO, kind.source), file) ? 'current' : kind.outdated
  return { file: kind.guard, copy, wired: kind.agents.filter((a) => guardWired(kind, project, a)) }
}

export function guardStatus(project, say = text('en')) {
  const r = status(DELETE_KIND, project)
  return {
    ...r,
    line: say('guard.status', {
      file: r.file,
      copy: say(`doctor.guard.${r.copy.split(' ')[0]}`),
      agents: r.wired.length ? r.wired.join(', ') : say('guard.noAgent')
    })
  }
}

export const TEST_GUARD_UNSUPPORTED = GUARD_AGENTS.filter((a) => !TEST_GUARD_AGENTS.includes(a))

export function testGuardStatus(project, say = text('en')) {
  const r = status(TEST_KIND, project)
  return {
    ...r,
    cannot: TEST_GUARD_UNSUPPORTED,
    line: say('testGuard.status', {
      file: r.file,
      copy: say(`doctor.testGuard.${r.copy.split(' ')[0]}`),
      agents: r.wired.length ? r.wired.join(', ') : say('guard.noAgent'),
      cannot: TEST_GUARD_UNSUPPORTED.join(', ')
    })
  }
}

export function portableGuardStatus(project, say = text('en')) {
  const r = status(PORTABLE_KIND, project)
  return {
    ...r,
    line: say('portableGuard.status', {
      file: r.file,
      copy: say(`doctor.portableGuard.${r.copy.split(' ')[0]}`),
      agents: r.wired.length ? r.wired.join(', ') : say('guard.noAgent')
    })
  }
}

export const OPENCODE_MIN = [1, 18, 29]

const older = (v, min) => {
  for (let i = 0; i < min.length; i++) if ((v[i] ?? 0) !== min[i]) return (v[i] ?? 0) < min[i]
  return false
}

function opencodeVersion(env, project) {
  const r = runSync('opencode', ['--version'], { env, cwd: project, project, encoding: 'utf8', timeout: 5000 })
  const m = `${r.stdout || ''}`.match(/(\d+)\.(\d+)\.(\d+)/)
  return m ? m.slice(1).map(Number) : null
}

export function guardWarnings(
  project,
  {
    env = process.env,
    platform = process.platform,
    version = opencodeVersion,
    which = () => null,
    say = text('en')
  } = {}
) {
  const wired = GUARD_AGENTS.filter((a) => guardWired(DELETE_KIND, project, a))
  const claude =
    wired.includes('claude') || guardWired(TEST_KIND, project, 'claude') || guardWired(PORTABLE_KIND, project, 'claude')
  const out = []
  if (wired.includes('opencode')) {
    const v = version(env, project)
    if (v && older(v, OPENCODE_MIN))
      out.push(say('doctor.warning.opencode', { version: v.join('.'), min: OPENCODE_MIN.join('.') }))
  }
  if (claude && platform === 'win32' && !env.CLAUDE_CODE_GIT_BASH_PATH && !which('bash', env))
    out.push(say('doctor.warning.gitBash'))
  return out
}
