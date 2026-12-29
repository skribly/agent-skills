/*
 * The README section check reads headings in one pass: `^## +(.+?)\s*$` took 25 s for a heading with 100 KB of blanks.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readmeHeadings } from '../.tools/check-standard.mjs'

const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('README headings in one pass', () => {
  it('reads a heading with 200 KB of blanks in well under a second', () => {
    assert.ok(millis(() => readmeHeadings(`## a${' '.repeat(200_000)}b`)) < 1000)
  })

  it('keeps the headings the old pattern found', () => {
    assert.deepEqual(
      readmeHeadings('# Title\n## Install  \n## Usage\t\n##  \ntext\n##No').map((h) => h.name),
      ['install', 'usage', ' ']
    )
  })
})
