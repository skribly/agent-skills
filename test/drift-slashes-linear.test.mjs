/*
 * The drift check removes outer slashes from documented paths and ignored folders in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../cli/lib/drift.mjs', import.meta.url), 'utf8')
const { withoutFinalSlashes, withoutOuterSlashes } = new Function(
  `${source.slice(source.indexOf('function withoutFinalSlashes('), source.indexOf('function foundBelow('))}
return { withoutFinalSlashes, withoutOuterSlashes }`
)()

describe('slashes in the drift check', () => {
  it('removes the same slashes as the earlier patterns', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 6; count += 1) {
      level = level.flatMap((text) => ['/', 'a'].map((part) => text + part))
      values.push(...level)
    }
    for (const value of values) {
      assert.equal(withoutFinalSlashes(value), value.replace(/\/+$/, ''))
      assert.equal(withoutOuterSlashes(value), value.replace(/^\/+|\/+$/g, ''))
    }
  })

  it('reads a long path with many slashes in one pass', () => {
    const value = `${'/'.repeat(100_000)}folder${'/'.repeat(100_000)}file`
    const started = Date.now()
    assert.ok(withoutFinalSlashes(value) === value)
    assert.ok(withoutOuterSlashes(`${value}///`) === `folder${'/'.repeat(100_000)}file`)
    assert.ok(Date.now() - started < 1000)
  })
})
