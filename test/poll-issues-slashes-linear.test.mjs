/*
 * The server issue polling template removes final slashes from GitHub addresses by reading from the end.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { settings } from '../templates/ci/server/poll-issues.mjs'

const base = { AGENT_REPO: 'owner/name', GH_TOKEN: 'test-token' }

describe('slashes in server polling addresses', () => {
  it('removes the same final slashes as the earlier pattern and keeps defaults', () => {
    for (const ending of ['', '/', '///', '//x', '//x///', '/x/']) {
      const api = `https://git.example.com/api${ending}`
      const host = `https://git.example.com${ending}`
      const s = settings({ ...base, GITHUB_API_URL: api, GITHUB_SERVER_URL: host })
      assert.equal(s.api, api.replace(/\/+$/, ''))
      assert.equal(s.host, host.replace(/\/+$/, ''))
    }
    const defaults = settings(base)
    assert.equal(defaults.api, 'https://api.github.com')
    assert.equal(defaults.host, 'https://github.com')
  })

  it('reads long polling addresses with many slashes in one pass', () => {
    const value = `https://git.example.com/${'/'.repeat(5000)}x`
    const started = Date.now()
    const s = settings({ ...base, GITHUB_API_URL: `${value}///`, GITHUB_SERVER_URL: value })
    assert.equal(s.api === value, true)
    assert.equal(s.host === value, true)
    assert.ok(Date.now() - started < 1000)
  })
})
