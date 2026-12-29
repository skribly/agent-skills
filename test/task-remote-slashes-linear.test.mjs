/*
 * Task workflows read the path of a remote address by removing leading and final slashes in one pass.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseRemote } from '../skills/task/scripts/lib/git.mjs'

describe('slashes in task workflow remotes', () => {
  it('reads the same paths as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 4; count += 1) {
      level = level.flatMap((text) => ['/', 'a', '.git'].map((part) => text + part))
      values.push(...level)
    }
    for (const value of new Set(values)) {
      const url = new URL(`https://example.test/${value}`)
      const expected = url.pathname
        .replace(/^\/+/, '')
        .replace(/\.git$/, '')
        .replace(/\/+$/, '')
      assert.deepEqual(parseRemote(url.href), { host: 'example.test', path: expected })
    }
    assert.deepEqual(parseRemote('git@example.test:team/app.git'), { host: 'example.test', path: 'team/app' })
    assert.equal(parseRemote(''), null)
    assert.equal(parseRemote('not a remote'), null)
  })

  it('reads a long remote with many slashes in one pass', () => {
    const path = `team${'/'.repeat(100_000)}app`
    const started = Date.now()
    const parsed = parseRemote(`https://example.test/${'/'.repeat(1000)}${path}///`)
    assert.ok(parsed?.path === path)
    assert.ok(Date.now() - started < 1000)
  })
})
