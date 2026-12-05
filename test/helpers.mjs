/*
 * Shared test helpers: every test runs in a temp dir with a fake HOME (and APPDATA and LOCALAPPDATA inside it, for the
 * agents that keep their settings there on Windows), so real ~/.claude, ~/.codex, %APPDATA%\devin etc.
 * are never touched.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const CLI = path.join(REPO, 'cli', 'agent-skills.mjs')
export const fixture = (name) => JSON.parse(readFileSync(path.join(REPO, 'test', 'fixtures', name), 'utf8'))

const SCRUB = [
  'XDG_CONFIG_HOME',
  'CLAUDE_CONFIG_DIR',
  'AGENT_SKILLS_CREDENTIALS',
  'AGENT_SKILLS_TRACKER',
  'REDMINE_URL',
  'REDMINE_API_KEY',
  'JIRA_URL',
  'JIRA_EMAIL',
  'JIRA_API_TOKEN',
  'JIRA_PAT',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'GITHUB_API_URL',
  'GITLAB_URL',
  'GITLAB_TOKEN',
  'LINEAR_API_KEY',
  'SKRIBLY_TRACKER_URL',
  'SKRIBLY_TRACKER_TOKEN',
  'SKRYBA_TRACKER_URL',
  'SKRYBA_TRACKER_TOKEN'
]

export function sandbox() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-test-'))
  const home = path.join(dir, 'home')
  const project = path.join(dir, 'project')
  mkdirSync(home, { recursive: true })
  mkdirSync(project, { recursive: true })
  const gitconfig = path.join(dir, 'gitconfig')
  writeFileSync(gitconfig, '[init]\n\tdefaultBranch = main\n')
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    AGENT_SKILLS_HOME: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    AGENT_SKILLS_CONFIG_DIR: path.join(home, '.config', 'agent-skills'),
    AGENT_SKILLS_NO_GH: '1',
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test User',
    GIT_AUTHOR_EMAIL: 'test@example.test',
    GIT_COMMITTER_NAME: 'Test User',
    GIT_COMMITTER_EMAIL: 'test@example.test'
  }
  for (const key of SCRUB) delete env[key]
  return { dir, home, project, env, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

export function cli(args, { env, cwd = REPO } = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], { env, cwd, encoding: 'utf8' })
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, out: `${result.stdout}${result.stderr}` }
}

export function git(args, { cwd, env }) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout.trim()
}

export function initRepo(dir, env) {
  git(['init', '-q'], { cwd: dir, env })
  git(['config', 'user.name', 'Test User'], { cwd: dir, env })
  git(['config', 'user.email', 'test@example.test'], { cwd: dir, env })
  git(['config', 'commit.gpgsign', 'false'], { cwd: dir, env })
  return dir
}

export function fakeFetch(routes, calls = []) {
  return async (input, init = {}) => {
    const url = new URL(String(input))
    const method = init.method || 'GET'
    calls.push({ url: url.href, method, headers: init.headers || {}, body: init.body })
    for (const [pattern, handler] of Object.entries(routes)) {
      const [m, p] = pattern.includes(' ') ? pattern.split(' ') : [null, pattern]
      if ((m && m !== method) || !`${url.pathname}${url.search}`.includes(p)) continue
      const result = typeof handler === 'function' ? handler(url, init) : handler
      if (result instanceof Response) return result
      return new Response(JSON.stringify(result), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response('{"error":"no route"}', { status: 404 })
  }
}
