/*
 * The work record hook removes final slashes from the Tracker address by reading from the end.
 */
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { credentials } from '../shared/scripts/work-record.mjs'

const read = (url, prefix = 'SKRIBLY') =>
  credentials({
    AGENT_SKILLS_CREDENTIALS: path.join(os.tmpdir(), 'skribly-no-such-credentials', 'none.env'),
    [`${prefix}_TRACKER_URL`]: url,
    [`${prefix}_TRACKER_TOKEN`]: 'test'
  })

describe('slashes in work record addresses', () => {
  it('removes the same final slashes as the earlier pattern and keeps the checks', () => {
    for (const prefix of ['SKRIBLY', 'SKRYBA']) {
      for (const origin of ['https://tracker.example.com', 'http://localhost:8100']) {
        for (const ending of ['', '/', '///', '//x', '//x///', '/x/']) {
          const url = `${origin}${ending}`
          assert.deepEqual(read(url, prefix), { url: url.replace(/\/+$/u, ''), token: 'test' })
        }
      }
    }
    assert.equal(read('http://tracker.example.com///'), null)
    assert.equal(read('///'), null)
  })

  it('reads a long Tracker address with many slashes in one pass', () => {
    const url = `https://tracker.example.com/${'/'.repeat(5000)}x`
    const started = Date.now()
    assert.equal(read(`${url}///`)?.url === url, true)
    assert.ok(Date.now() - started < 1000)
  })
})
