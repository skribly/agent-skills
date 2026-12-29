/*
 * Skill bodies lose notes about paths relative to this file in one pass through the text.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { rewriteBody } from '../cli/lib/adapters.mjs'

const earlier = (body, prefix) =>
  body
    .replace(/\s*\(path(?:s)? relative to this file[^)]*\)/g, '')
    .replace(/(\]\(|`|\s|\()((?:reference|scripts|templates)\/)/g, `$1${prefix}/$2`)
    .trim()

describe('relative path notes in skill bodies', () => {
  it('rewrites bodies the same way as the earlier pattern', () => {
    const parts = [
      'a',
      ' ',
      '\n',
      '\t',
      '(',
      ')',
      '(path',
      '(path relative to this file',
      '(paths relative to this file',
      ' `reference/a`',
      '](scripts/b)'
    ]
    let seed = 121
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.equal(rewriteBody(text, '../shared'), earlier(text, '../shared'), JSON.stringify(text))
    }
  })

  it('reads a long body with many unclosed notes in one pass', () => {
    const text = `Start ${'(path relative to this file '.repeat(20_000)}`
    const started = Date.now()
    assert.equal(rewriteBody(`${text}) end (paths relative to this file: see above) done`, 'base'), 'Start end done')
    assert.equal(rewriteBody(text, 'base') === text.trimEnd(), true)
    assert.ok(Date.now() - started < 1000)
  })
})
