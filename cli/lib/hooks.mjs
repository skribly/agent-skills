/*
 * This module installs, removes, and reports the status of the agent-skills commit message hook.
 * The command line interface uses it to manage hooks that remove generated attribution text.
 * Installs a git commit-msg hook that strips AI co-author trailers and "Generated with" footers. The lines speak the
 * language of `--lang` (cli/lang/<lang>/hooks.json).
 */
import { runFile } from '../../shared/scripts/launch.mjs'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { fail, text } from './lang.mjs'
import { REPO } from './paths.mjs'

export const MARKER = '# agent-skills commit-msg hook'
const SCRIPT = 'agent-skills-commit-msg.cjs'
const PREVIOUS = 'commit-msg.pre-agent-skills'
const SOURCE = path.join(REPO, 'cli', 'hooks', 'commit-msg.cjs')

const git = (args, cwd) => {
  try {
    return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

export const WRAPPER = `#!/bin/sh
${MARKER}: strips AI co-author trailers and "Generated with" footers.
# Remove with: agent-skills hooks uninstall
hook_dir=$(dirname "$0")
if command -v node >/dev/null 2>&1; then
  node "$hook_dir/${SCRIPT}" "$1" || exit $?
fi
prev="$hook_dir/${PREVIOUS}"
# Git for Windows treats scripts starting with #! as executable; mirror that for the chained hook.
if [ -x "$prev" ] || { [ -n "$WINDIR" ] && [ -f "$prev" ] && [ "$(head -c 2 "$prev")" = "#!" ]; }; then
  exec "$prev" "$@"
fi
`

function locate(project) {
  const root = git(['rev-parse', '--show-toplevel'], project)
  if (!root) throw fail('error.notGit', { path: project })
  const hooksPath = git(['config', '--get', 'core.hooksPath'], root)
  const dir = path.resolve(root, git(['rev-parse', '--git-path', 'hooks'], root))
  const gitHooks = path.resolve(root, git(['rev-parse', '--git-common-dir'], root), 'hooks')
  return { root, dir, hooksPath, gitHooks }
}

export function hookStatus(project, { describe = (error) => error.message } = {}) {
  try {
    const { dir, hooksPath } = locate(project)
    const file = path.join(dir, 'commit-msg')
    const installed = existsSync(file) && readFileSync(file, 'utf8').includes(MARKER)
    return { installed, dir, hooksPath, chained: existsSync(path.join(dir, PREVIOUS)) }
  } catch (error) {
    return { installed: false, error: describe(error) }
  }
}

export function installHook(project, { force = false, dryRun = false, say = text('en') } = {}) {
  const { dir, hooksPath, gitHooks } = locate(project)
  const lines = []
  if (hooksPath && !force) {
    const script = path.join(gitHooks, SCRIPT)
    if (!dryRun) {
      mkdirSync(gitHooks, { recursive: true })
      copyFileSync(SOURCE, script)
    }
    lines.push(say('hooks.hooksPath', { path: hooksPath }))
    lines.push(say('hooks.addLine', { line: `node "${script.split(path.sep).join('/')}" "$1"` }))
    lines.push(say('hooks.force'))
    return { lines, wired: false }
  }
  const file = path.join(dir, 'commit-msg')
  const script = path.join(dir, SCRIPT)
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : null
  if (!dryRun) mkdirSync(dir, { recursive: true })
  if (existing && !existing.includes(MARKER)) {
    if (existsSync(path.join(dir, PREVIOUS)))
      throw new Error(say('hooks.previousExists', { file: path.join(dir, PREVIOUS) }))
    if (!dryRun) renameSync(file, path.join(dir, PREVIOUS))
    lines.push(say('hooks.kept', { name: PREVIOUS }))
  }
  if (!dryRun) {
    copyFileSync(SOURCE, script)
    writeFileSync(file, WRAPPER)
    chmodSync(file, 0o755)
    chmodSync(script, 0o755)
  }
  lines.push(say(existing?.includes(MARKER) ? 'hooks.updated' : 'hooks.installed', { file }))
  return { lines, wired: true }
}

export function uninstallHook(project, { dryRun = false, say = text('en') } = {}) {
  const { dir, gitHooks } = locate(project)
  const lines = []
  const file = path.join(dir, 'commit-msg')
  if (existsSync(file) && readFileSync(file, 'utf8').includes(MARKER)) {
    if (!dryRun) rmSync(file)
    lines.push(say('hooks.removed', { file }))
    if (existsSync(path.join(dir, PREVIOUS))) {
      if (!dryRun) renameSync(path.join(dir, PREVIOUS), file)
      lines.push(say('hooks.restored'))
    }
  }
  for (const d of new Set([dir, gitHooks])) {
    const script = path.join(d, SCRIPT)
    if (existsSync(script)) {
      if (!dryRun) rmSync(script)
      lines.push(say('hooks.removed', { file: script }))
    }
  }
  if (!lines.length) lines.push(say('hooks.none'))
  return { lines }
}
