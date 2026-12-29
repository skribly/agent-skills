#!/usr/bin/env node
/*
 * The server side of the coding agent template: a timer starts this script (in the small container of this folder),
 * it asks GitHub for the open issues of AGENT_REPO that carry the label AGENT_LABEL (default "agent"), and for each,
 * at most AGENT_MAX_ISSUES per run (default 1), it clones the repository fresh into a temporary folder, copies
 * run-agent.mjs (beside this script in the container, one folder up in templates/ci/) in as .agent-ci/run-agent.mjs and runs the phases plan, code, review and pr there. The label is
 * swapped for AGENT_DONE_LABEL (default "agent-ran") before the phases start, so an issue runs once even when a phase
 * fails; adding the label again asks for a new run. Nothing is ever merged: the run ends in a draft pull request.
 * GH_TOKEN comes from the environment file of the timer and is never printed: git receives it as an HTTP header set
 * through GIT_CONFIG_* variables, never in a URL or an argument, and gh reads GH_TOKEN itself. The issue title and
 * body reach run-agent.mjs as environment variables, never through a shell. Zero dependencies, Node 20 or newer.
 * Usage: node poll-issues.mjs [--dry-run]   (--dry-run lists the issues it would take and changes nothing)
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PHASES = ['plan', 'code', 'review', 'pr']
const RUNNER = [path.join(HERE, 'run-agent.mjs'), path.join(HERE, '..', 'run-agent.mjs')].find((file) => existsSync(file))
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

const count = (value, fallback) => {
  const n = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const withoutFinalSlashes = (value) => {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

export function settings(env = process.env) {
  const repo = String(env.AGENT_REPO ?? '').trim()
  if (!REPO.test(repo)) throw new Error('AGENT_REPO must name the repository as owner/name')
  if (!env.GH_TOKEN) throw new Error('GH_TOKEN is missing from the environment file of the timer')
  return {
    repo,
    label: env.AGENT_LABEL || 'agent',
    done: env.AGENT_DONE_LABEL || 'agent-ran',
    max: count(env.AGENT_MAX_ISSUES, 1),
    api: withoutFinalSlashes(env.GITHUB_API_URL || 'https://api.github.com'),
    host: env.GITHUB_SERVER_URL ? withoutFinalSlashes(env.GITHUB_SERVER_URL) : 'https://github.com'
  }
}

export function pickIssues(list, { max }) {
  return (Array.isArray(list) ? list : [])
    .filter((item) => item && !item.pull_request && Number.isInteger(item.number) && item.number > 0)
    .toSorted((a, b) => a.number - b.number)
    .slice(0, max)
    .map((item) => ({ number: item.number, title: String(item.title ?? ''), body: String(item.body ?? '') }))
}

export function gitAuthEnv(token, env = {}) {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
  return {
    ...env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`
  }
}

export function phaseEnv(issue, base, env) {
  return {
    ...env,
    AGENT_BASE: base,
    ISSUE_NUMBER: String(issue.number),
    ISSUE_TITLE: issue.title,
    ISSUE_BODY: issue.body
  }
}

async function github(s, token, method, route, body, fetcher = fetch) {
  const response = await fetcher(`${s.api}/repos/${s.repo}${route}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  })
  if (!response.ok) throw new Error(`GitHub API ${method} ${route} answered ${response.status}`)
  return response.status === 204 ? null : response.json()
}

function step(file, args, { cwd, env }) {
  const r = spawnSync(file, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], encoding: 'utf8' })
  if (r.error) throw new Error(`${file} could not start: ${r.error.code ?? r.error.message}`)
  if (r.status !== 0) throw new Error(`${file} ${args[0] ?? ''} exited with ${r.status}`)
}

export async function main({ argv = process.argv.slice(2), env = process.env, fetcher = fetch } = {}) {
  const s = settings(env)
  if (!RUNNER) throw new Error('run-agent.mjs is not beside this script or one folder up')
  const token = env.GH_TOKEN
  const call = (method, route, body) => github(s, token, method, route, body, fetcher)
  const query = `?state=open&labels=${encodeURIComponent(s.label)}&sort=created&direction=asc&per_page=50`
  const issues = pickIssues(await call('GET', `/issues${query}`), s)
  if (!issues.length) {
    console.log(`poll-issues: no open issue of ${s.repo} carries the label ${s.label}`)
    return 0
  }
  if (argv.includes('--dry-run')) {
    for (const issue of issues) console.log(`poll-issues: would run on #${issue.number}`)
    return 0
  }
  const { default_branch: base } = await call('GET', '')
  const auth = gitAuthEnv(token, env)
  let failed = 0
  for (const issue of issues) {
    await call('DELETE', `/issues/${issue.number}/labels/${encodeURIComponent(s.label)}`)
    await call('POST', `/issues/${issue.number}/labels`, { labels: [s.done] })
    const work = mkdtempSync(path.join(os.tmpdir(), `agent-ci-${issue.number}-`))
    try {
      step('git', ['clone', '--quiet', '--branch', base, `${s.host}/${s.repo}.git`, work], { cwd: os.tmpdir(), env: auth })
      mkdirSync(path.join(work, '.agent-ci'), { recursive: true })
      copyFileSync(RUNNER, path.join(work, '.agent-ci', 'run-agent.mjs'))
      for (const phase of PHASES)
        step(process.execPath, ['.agent-ci/run-agent.mjs', phase], { cwd: work, env: phaseEnv(issue, base, auth) })
      console.log(`poll-issues: #${issue.number} ended in a draft pull request`)
    } catch (error) {
      failed += 1
      console.error(`poll-issues: #${issue.number} stopped: ${error.message}`)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }
  return failed ? 1 : 0
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntry()) {
  main().then(
    (code) => {
      process.exitCode = code
    },
    (error) => {
      console.error(`poll-issues: ${error.message}`)
      process.exitCode = 1
    }
  )
}
