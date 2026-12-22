/*
 * Text taken from trackers, READMEs, feeds and audited pages goes through tag, comment, CDATA and script cutters that
 * must read in one pass: 200 KB of unclosed openers (`<!--`, `<![CDATA[`, `<script `, `<a `) is read in well under a
 * second, and the result for ordinary markup is the one the patterns gave before.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readmeSummary } from '../shared/scripts/project.mjs'
import { readmeSummary as skillReadmeSummary } from '../skills/project/scripts/project.mjs'
import { plain } from '../skills/newsletter/scripts/collect.mjs'
import { clean } from '../skills/task/scripts/lib/text.mjs'
import { scanText } from '../skills/design-review/scripts/design-review.mjs'

const within = (fn, ms = 1000) => {
  const started = Date.now()
  fn()
  assert.ok(Date.now() - started < ms, `took ${Date.now() - started} ms`)
}

describe('linear text cutters', () => {
  it('cut comments, tags, CDATA and elements of ordinary markup as before', () => {
    assert.equal(clean('a<!-- x -->b\r\n\r\n\r\nc'), 'ab\n\nc')
    assert.equal(clean('keep <!-- open'), 'keep <!-- open')
    assert.equal(clean('a  \t\nb \n\n\n\nc  '), 'a\nb\n\nc')
    assert.equal(
      readmeSummary('<!-- c -->\n\nA plain <b>summary</b> of the project that is long enough.\n'),
      'A plain summary of the project that is long enough.'
    )
    assert.equal(
      plain('<p>Hi <b>there</b></p><script>x()</script><style>y</style><![CDATA[<i>z</i>]]> a <> b <3 c'),
      'Hi there z a <> b <3 c'
    )
  })

  it('read 200 KB of unclosed openers in well under a second', () => {
    within(() => clean('<!--'.repeat(50000)))
    within(() => clean(`x${' '.repeat(100000)}y`))
    within(() => readmeSummary('<!--'.repeat(50000)))
    within(() => skillReadmeSummary('<a '.repeat(70000)))
    within(() => plain('<a '.repeat(70000)))
    within(() => plain('<![CDATA['.repeat(25000)))
    within(() => plain('<script '.repeat(30000)))
    within(() => scanText('<a '.repeat(70000), 'page.html', { page: true }))
  })
})
