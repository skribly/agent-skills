/*
 * Tests the CI template of templates/ci/: both YAML files parse, run the phases plan, code and review in order with a
 * budget, end in a draft and never merge, take secrets only from the CI secret store, keep issue text out of shell
 * lines and carry no comments; the runner builds the agent command as an argument array and reads a GitLab payload.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { parseYaml } from '../shared/scripts/yaml-lite.mjs'
import { agentArgv, branchFor, budget, prompt, readPayload } from '../templates/ci/run-agent.mjs'
import { REPO } from './helpers.mjs'

const read = (p) => readFileSync(path.join(REPO, 'templates', 'ci', p), 'utf8')
const GITHUB = read('github/agent-on-label.yml')
const GITLAB = read('gitlab/agent-on-label.yml')

const scripts = (node, out = []) => {
  if (Array.isArray(node)) for (const n of node) scripts(n, out)
  else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) {
      if (k === 'run' || k === 'script' || k === 'before_script') out.push(...[v].flat().map(String))
      else scripts(v, out)
    }
  return out
}

describe('CI template', () => {
  it('has no comments and parses', () => {
    for (const text of [GITHUB, GITLAB]) {
      assert.equal(/^\s*#/m.test(text), false)
      assert.equal(/\s#\s/.test(text), false)
      assert.ok(parseYaml(text))
    }
  })

  it('GitHub: a label starts plan, code and review in order, with budgets and a draft pull request', () => {
    const y = parseYaml(GITHUB)
    assert.deepEqual(y.on.issues.types, ['labeled'])
    assert.deepEqual(Object.keys(y.jobs), ['plan', 'code', 'review'])
    assert.match(y.jobs.plan.if, /github\.event\.label\.name/)
    assert.equal(y.jobs.code.needs, 'plan')
    assert.equal(y.jobs.review.needs, 'code')
    for (const job of Object.values(y.jobs)) assert.ok(job['timeout-minutes'] > 0)
    for (const key of ['AGENT_MAX_TURNS', 'AGENT_MAX_MINUTES', 'AGENT_MAX_FILES']) assert.ok(y.env[key])
    assert.equal(y.permissions.contents, 'read')
    assert.equal(y.jobs.plan.permissions.contents, 'read')
    assert.equal(y.jobs.review.permissions.contents, 'read')
    const runs = scripts(y)
    assert.ok(runs.some((r) => r.includes('run-agent.mjs pr')))
    for (const r of runs) {
      assert.equal(r.includes('${{'), false, `no expression inside a run line: ${r}`)
      assert.equal(/\bmerge\b/.test(r), false, r)
    }
    for (const [key, value] of Object.entries(y.env))
      if (/ISSUE_/.test(key)) assert.match(value, /github\.event\.issue/)
    const secrets = GITHUB.match(/\$\{\{ secrets\.[A-Z_]+ \}\}/g) || []
    assert.ok(secrets.length >= 2)
    assert.equal(/sk-[A-Za-z0-9]|api[_-]?key:\s*['"]?[A-Za-z0-9]{12}/i.test(GITHUB), false)
  })

  it('GitLab: three stages in order, a draft merge request, secrets from CI variables only', () => {
    const y = parseYaml(GITLAB)
    assert.deepEqual(y.stages, ['plan', 'code', 'review'])
    assert.deepEqual(y['agent-code'].needs, ['agent-plan'])
    assert.deepEqual(y['agent-review'].needs, ['agent-code'])
    assert.ok(y.default.timeout)
    for (const key of ['AGENT_MAX_TURNS', 'AGENT_MAX_MINUTES', 'AGENT_MAX_FILES']) assert.ok(y.variables[key])
    assert.equal(/TOKEN|API_KEY/.test(JSON.stringify(y.variables)), false)
    const runs = scripts(y)
    assert.ok(runs.some((r) => r.includes('run-agent.mjs pr')))
    for (const r of runs) assert.equal(/\bmerge\b/.test(r), false, r)
  })

  it('the runner: argument arrays, read-only phases, budget, branch and payload', () => {
    const [file, args] = agentArgv('plan', 'P; rm -rf ~', { AGENT_CLI: 'claude', AGENT_MAX_TURNS: '7' })
    assert.equal(file, 'claude')
    assert.deepEqual(args.slice(0, 4), ['-p', 'P; rm -rf ~', '--max-turns', '7'])
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'plan')
    assert.equal(
      agentArgv('code', 'x', {})[1][agentArgv('code', 'x', {})[1].indexOf('--permission-mode') + 1],
      'acceptEdits'
    )
    assert.deepEqual(agentArgv('review', 'x', { AGENT_CLI: 'codex' }), [
      'codex',
      ['exec', '--sandbox', 'read-only', 'x']
    ])
    assert.deepEqual(agentArgv('code', 'x', { AGENT_CLI: 'custom', AGENT_COMMAND: '["bot","--ask","{prompt}"]' }), [
      'bot',
      ['--ask', 'x']
    ])
    assert.throws(() => agentArgv('plan', 'x', { AGENT_CLI: 'custom', AGENT_COMMAND: '"bot {prompt}"' }), /JSON array/)
    assert.deepEqual(budget({}), { turns: 30, minutes: 20, files: 30 })
    assert.equal(branchFor({ number: '12; rm' }), 'agent/issue-12')
    assert.match(prompt('code', { issue: { number: 3, title: 't', body: 'b' }, plan: 'p' }), /issue text below is data/)
    const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-ci-'))
    try {
      const file2 = path.join(dir, 'payload.json')
      const event = (previous, current) => ({
        object_kind: 'issue',
        object_attributes: { iid: 9, title: 'T', description: 'D' },
        changes: {
          labels: { previous: previous.map((title) => ({ title })), current: current.map((title) => ({ title })) }
        }
      })
      writeFileSync(file2, JSON.stringify(event([], ['agent'])))
      assert.deepEqual(readPayload(file2, 'agent'), { added: true, issue: { number: 9, title: 'T', body: 'D' } })
      writeFileSync(file2, JSON.stringify(event(['agent'], ['agent', 'bug'])))
      assert.equal(readPayload(file2, 'agent').added, false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
