/*
 * Release notes remove the final pull request number from a commit subject by reading it from the end.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { classify } from '../skills/release-notes/scripts/changes.mjs'

describe('pull request numbers in release notes', () => {
  it('removes the same final references as the earlier pattern', () => {
    const parts = ['a', ' ', '\t', '(', '#', '1', ')', '(#12)', '#3']
    let seed = 11
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = 'add change '
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const expected = text.replace(/\s*\((#\d+)\)\s*$/, '').replace(/^[a-z]/, (c) => c.toUpperCase())
      assert.equal(classify(text).text, expected, text)
    }
  })

  it('reads a long subject with many spaces in one pass', () => {
    const text = `Add change${' '.repeat(100_000)}end`
    const started = Date.now()
    assert.equal(classify(text).text, text)
    assert.equal(classify('Add change (#12)  ').text, 'Add change')
    assert.ok(Date.now() - started < 1000)
  })
})
