/*
 * The Playwright report shortens the location of a failure to its last two path segments in one pass.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { condense } from '../skills/e2e-tests/scripts/pw-report.mjs'

const failedAt = (file) =>
  condense({
    suites: [
      {
        title: 'suite',
        specs: [
          {
            title: 'test',
            file: 'a.spec.ts',
            line: 1,
            tests: [
              {
                status: 'unexpected',
                results: [{ status: 'failed', error: { message: 'x', location: { file, line: 7 } } }]
              }
            ]
          }
        ]
      }
    ]
  }).failed[0].failedAt

describe('failure locations in Playwright reports', () => {
  it('keeps the same location as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 5; count += 1) {
      level = level.flatMap((text) => ['/', '\\', 'a', '\n'].map((part) => text + part))
      values.push(...level)
    }
    for (const file of values) {
      const expected = file.replace(/^.*?(?=[^/\\]+[/\\][^/\\]+$)/, '')
      assert.equal(failedAt(file), `${expected}:7`, JSON.stringify(file))
    }
    assert.equal(failedAt('/work/tests/login.spec.ts'), 'tests/login.spec.ts:7')
  })

  it('reads a long path in one pass', () => {
    const file = '/'.repeat(100_000)
    const started = Date.now()
    assert.ok(failedAt(file) === `${file}:7`)
    assert.equal(failedAt(`${file}tests/login.spec.ts`), 'tests/login.spec.ts:7')
    assert.ok(Date.now() - started < 1000)
  })
})
