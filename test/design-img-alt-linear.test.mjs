/*
 * Tests that design-review finds an `<img>` without alt in one pass. `/<img\b(?![^>]*\balt=)[^>]*>/i` rescanned a line
 * with many `<img` starts and no `>`: 80 KB took about 3 s.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { imgWithoutAlt } from '../skills/design-review/scripts/design-review.mjs'

describe('design-review img alt in one pass', () => {
  it('reads 200 KB of img starts in well under a second', () => {
    const started = Date.now()
    imgWithoutAlt('<img '.repeat(40_000))
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps the answer of the old pattern', () => {
    assert.equal(imgWithoutAlt('<img src="a.png">'), true)
    assert.equal(imgWithoutAlt('<img src="a.png" alt="">'), false)
    assert.equal(imgWithoutAlt('<IMG SRC="a.png" ALT="a">'), false)
    assert.equal(imgWithoutAlt('<img data-alt="a">'), false)
    assert.equal(imgWithoutAlt('<imgx src="a.png">'), false)
    assert.equal(imgWithoutAlt('<img src="a.png"'), false)
    assert.equal(imgWithoutAlt('<img alt="a"><img src="b">'), true)
  })
})
