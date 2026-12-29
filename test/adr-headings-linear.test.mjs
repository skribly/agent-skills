/*
 * Tests that the ADR reader reads `## ` and `### ` headings in one pass: `/^#{2,3} (.+?)\s*$/` took about 10 s for a
 * heading with 80 KB of blanks.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { adrHeading, parseAdr } from '../skills/adr/scripts/adr.mjs'

describe('ADR headings in one pass', () => {
  it('reads a heading with 200 KB of blanks in well under a second', () => {
    const started = Date.now()
    adrHeading(`## a${' '.repeat(200_000)}x`)
    adrHeading(`### ${' '.repeat(200_000)}x`)
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps the headings the old pattern found', () => {
    assert.equal(adrHeading('## Context  '), 'Context')
    assert.equal(adrHeading('### Decision\t'), 'Decision')
    assert.equal(adrHeading('##  '), ' ')
    assert.equal(adrHeading('## '), null)
    assert.equal(adrHeading('#### Deeper'), null)
    assert.equal(adrHeading('##No space'), null)
    assert.equal(adrHeading('## a\u2028b'), null)
    const { sections } = parseAdr('# Title\n\n## Context\ntext\n\n### Detail \nmore\n')
    assert.deepEqual(Object.keys(sections), ['Context', 'Detail'])
    assert.equal(sections.Detail, 'more')
  })
})
