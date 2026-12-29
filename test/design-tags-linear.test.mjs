/*
 * The design review checks language, skip link and external script tags in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/design-review/scripts/design-review.mjs', import.meta.url), 'utf8')
const helpers = new Function(
  `${source.slice(source.indexOf('const reviewLowerChar'), source.indexOf('export function scanText('))}
return { hasReviewTag, REVIEW_SCRIPT_SRC, REVIEW_LANG, REVIEW_CONTENT }`
)()

const cases = [
  ['<script', helpers.REVIEW_SCRIPT_SRC, /<script\b[^>]*\bsrc=["']https?:\/\//i],
  ['<html', helpers.REVIEW_LANG, /<html[^>]*\blang=/i],
  ['<a', helpers.REVIEW_CONTENT, /<a[^>]*href=["']#content["']/i]
]

describe('HTML tags in design review', () => {
  it('returns the same results as the earlier patterns', () => {
    const parts = [
      '<script',
      '<SCRIPTS',
      '<html',
      '<HTML',
      '<a',
      '<A',
      ' ',
      '>',
      'x',
      '_',
      'lang=',
      'src="https://',
      "src='http://",
      'href="#content"',
      'href=\'#content"'
    ]
    let seed = 167
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (const [tag, attribute, old] of cases) {
      for (let count = 0; count < 3000; count += 1) {
        let text = ''
        const length = random(9)
        for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
        assert.equal(helpers.hasReviewTag(text, tag, attribute), old.test(text), `${tag}: ${JSON.stringify(text)}`)
      }
    }
    assert.equal((source.match(/hasReviewTag\(/g) || []).length, 4)
  })

  it('reads pages with many repeated tags quickly', () => {
    const started = Date.now()
    for (const [tag, attribute] of cases) {
      assert.equal(helpers.hasReviewTag(`${tag} `.repeat(50000), tag, attribute), false)
    }
    assert.ok(Date.now() - started < 1000)
  })
})
