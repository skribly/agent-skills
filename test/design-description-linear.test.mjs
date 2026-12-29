/*
 * The design review reads the description metadata in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/design-review/scripts/design-review.mjs', import.meta.url), 'utf8')
const start = source.indexOf('const reviewLowerChar')
const endMarker = source.slice(start).search(/^(?:export )?function scanText\(/m)
const reviewDescription = new Function(
  `${source.slice(start, start + endMarker)}
return reviewDescription`
)()

describe('description metadata in design review', () => {
  it('returns the same description as the earlier pattern', () => {
    assert.ok(source.includes('const desc = reviewDescription(text);'))
    const old = /<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i
    const parts = [
      '<meta',
      '<META',
      'name="description"',
      "NAME='description'",
      'content="',
      "CONTENT='",
      '"',
      "'",
      '>',
      'x',
      ' ',
      'İ'
    ]
    let seed = 163
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.equal(reviewDescription(text), (text.match(old) || [])[1], JSON.stringify(text))
    }
  })

  it('reads a page with many repeated meta tags quickly', () => {
    const started = Date.now()
    assert.equal(reviewDescription('<meta'.repeat(100000)), undefined)
    assert.ok(Date.now() - started < 1000)
  })
})
