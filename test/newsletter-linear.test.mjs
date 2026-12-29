/*
 * The newsletter collector reads Atom and RSS entries, their fields and their links in one pass, also when a feed
 * from outside has many opening tags that never close.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseFeed } from '../skills/newsletter/scripts/collect.mjs'

describe('newsletter feeds in one pass', () => {
  it('reads Atom and RSS entries as before', () => {
    assert.deepEqual(
      parseFeed(
        'İ<entry><title type="text">One</title><link rel="self" href="https://x.test/self"/><link href="https://x.test/one"/><summary>First</summary></ENTRY>'
      ),
      [{ title: 'One', link: 'https://x.test/one', date: '', summary: 'First' }]
    )
    assert.deepEqual(
      parseFeed('<item><title>Two</title><link>https://x.test/two</link><description>d</description></item>'),
      [{ title: 'Two', link: 'https://x.test/two', date: '', summary: 'd' }]
    )
    assert.deepEqual(parseFeed('<entry><title>open</title>'), [])
  })

  it('reads field names that contain capital letters or a colon', () => {
    assert.deepEqual(
      parseFeed(
        '<item><title>Three</title><pubDate>Tue, 10 Nov 2026 15:00:00 +0000</pubDate><content:encoded>Body</content:encoded></item>'
      ),
      [{ title: 'Three', link: '', date: 'Tue, 10 Nov 2026 15:00:00 +0000', summary: 'Body' }]
    )
  })

  it('reads feeds with many unclosed tags in well under a second', () => {
    const started = Date.now()
    parseFeed('<entry>'.repeat(40_000))
    parseFeed('<item>'.repeat(40_000))
    parseFeed(`<entry>${'<title>'.repeat(40_000)}</entry>`)
    parseFeed(`<entry>${'<link x'.repeat(40_000)}</entry>`)
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`)
  })
})
