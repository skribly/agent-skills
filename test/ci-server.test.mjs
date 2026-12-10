/*
 * Tests the server side of the CI template (templates/ci/server/): the settings refuse a bad repository name or a
 * missing token, the issue pick skips pull requests and takes the oldest first within the budget, the token reaches
 * git only as a header, the issue text reaches the runner only as environment variables, a dry run lists the issues
 * and changes nothing on GitHub, and the container and unit files keep secrets out and run without root.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { gitAuthEnv, main, phaseEnv, pickIssues, settings } from '../templates/ci/server/poll-issues.mjs'
import { REPO } from './helpers.mjs'

const read = (p) => readFileSync(path.join(REPO, 'templates', 'ci', 'server', p), 'utf8')
const ENV = { AGENT_REPO: 'acme/shop', GH_TOKEN: 'test-token-value' }

describe('CI template on a server', () => {
  it('reads its settings and refuses a bad repository or a missing token', () => {
    const s = settings(ENV)
    assert.equal(s.repo, 'acme/shop')
    assert.equal(s.label, 'agent')
    assert.equal(s.done, 'agent-ran')
    assert.equal(s.max, 1)
    assert.equal(s.api, 'https://api.github.com')
    assert.equal(settings({ ...ENV, AGENT_MAX_ISSUES: '3', AGENT_LABEL: 'bot' }).max, 3)
    for (const repo of ['', 'shop', 'acme/shop/x', 'acme/../x y', 'https://github.com/acme/shop'])
      assert.throws(() => settings({ ...ENV, AGENT_REPO: repo }), /owner\/name/)
    assert.throws(() => settings({ AGENT_REPO: 'acme/shop' }), /GH_TOKEN/)
  })

  it('picks issues, never pull requests, oldest first, within the budget', () => {
    const list = [
      { number: 9, title: 'later', body: null },
      { number: 4, title: 'a pull request', pull_request: {} },
      { number: 2, title: 'first', body: 'do it' },
      { number: 0, title: 'broken' },
      null
    ]
    assert.deepEqual(pickIssues(list, { max: 1 }), [{ number: 2, title: 'first', body: 'do it' }])
    assert.deepEqual(
      pickIssues(list, { max: 5 }).map((i) => i.number),
      [2, 9]
    )
    assert.deepEqual(pickIssues({ message: 'Not Found' }, { max: 1 }), [])
  })

  it('hands the token to git as a header and the issue to the runner as variables', () => {
    const auth = gitAuthEnv('test-token-value', { PATH: '/usr/bin' })
    assert.equal(auth.PATH, '/usr/bin')
    assert.equal(auth.GIT_CONFIG_KEY_0, 'http.extraHeader')
    assert.equal(
      auth.GIT_CONFIG_VALUE_0,
      `Authorization: Basic ${Buffer.from('x-access-token:test-token-value').toString('base64')}`
    )
    assert.equal(JSON.stringify(auth).includes('https://x-access-token'), false)
    const env = phaseEnv({ number: 7, title: '$(touch x)', body: '`id`' }, 'main', auth)
    assert.equal(env.ISSUE_NUMBER, '7')
    assert.equal(env.ISSUE_TITLE, '$(touch x)')
    assert.equal(env.ISSUE_BODY, '`id`')
    assert.equal(env.AGENT_BASE, 'main')
  })

  it('a dry run only reads the open labelled issues', async () => {
    const calls = []
    const fetcher = async (url, options) => {
      calls.push({ url, method: options.method, auth: options.headers.authorization })
      return { ok: true, status: 200, json: async () => [{ number: 3, title: 't', body: 'b' }] }
    }
    const lines = []
    const log = console.log
    console.log = (line) => lines.push(line)
    try {
      assert.equal(await main({ argv: ['--dry-run'], env: ENV, fetcher }), 0)
    } finally {
      console.log = log
    }
    assert.deepEqual(
      calls.map((c) => c.method),
      ['GET']
    )
    assert.match(calls[0].url, /^https:\/\/api\.github\.com\/repos\/acme\/shop\/issues\?state=open&labels=agent&/)
    assert.equal(calls[0].auth, 'Bearer test-token-value')
    assert.deepEqual(lines, ['poll-issues: would run on #3'])
    assert.equal(lines.join('\n').includes('test-token-value'), false)
  })

  it('keeps secrets out of the image and the units, and runs without root', () => {
    const docker = read('Dockerfile')
    assert.match(docker, /^USER node$/m)
    assert.equal(/ANTHROPIC_API_KEY|OPENAI_API_KEY|GH_TOKEN/.test(docker), false)
    const service = read('agent-ci.service')
    assert.match(service, /--env-file %h\/\.config\/agent-ci\/REPOSITORY\.env/)
    assert.match(service, /--memory \S+ --cpus \S+ --pids-limit \d+/)
    assert.match(read('agent-ci.timer'), /OnUnitActiveSec=15m/)
    for (const line of read('agent-ci.env.example').trim().split('\n')) {
      const [name, value] = line.split('=')
      if (/TOKEN|KEY/.test(name)) assert.equal(value, '', `${name} must stay empty in the example`)
    }
    for (const file of ['Dockerfile', 'agent-ci.service', 'agent-ci.timer', 'agent-ci.env.example'])
      assert.equal(/^\s*#/m.test(read(file)), false, `${file} carries a comment`)
  })
})
