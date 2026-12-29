/*
 * The search engine audit reads sitemap addresses from robots files in one pass.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { robotsVerdict } from '../skills/seo-audit/scripts/seo.mjs'

const earlier = (text) => [...text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1])

describe('sitemap addresses in robots files', () => {
  it('reads the same sitemap addresses as the earlier pattern', () => {
    const parts = ['sitemap', 'SITEMAP', ':', ' ', '\t', '\n', '\r', '\u2028', '\u2029', 'x', '#', 'Sitemap:a']
    let seed = 140
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(robotsVerdict(text, '/').sitemaps, earlier(text), JSON.stringify(text))
    }
    assert.deepEqual(robotsVerdict('Sitemap: https://example.test/sitemap.xml', '/').sitemaps, [
      'https://example.test/sitemap.xml'
    ])
  })

  it('reads a robots file with many blank lines in one pass', () => {
    const text = `${'\n'.repeat(150_000)}Sitemap: https://example.test/s.xml`
    const started = Date.now()
    assert.deepEqual(robotsVerdict(text, '/').sitemaps, ['https://example.test/s.xml'])
    assert.ok(Date.now() - started < 1000)
  })
})
