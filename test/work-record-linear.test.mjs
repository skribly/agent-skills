/*
 * The credentials file reader of the work record unquotes a value in one pass: `(.*?)` and `\s+#` rescanned a long run
 * of blanks, and 100 KB took about 8 s.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { credentials } from '../shared/scripts/work-record.mjs'

const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

const read = (line) => {
  const file = join(mkdtempSync(join(tmpdir(), 'work-record-')), 'credentials.env')
  writeFileSync(file, `SKRIBLY_TRACKER_URL=https://tracker.test\n${line}\n`)
  return credentials({ AGENT_SKILLS_CREDENTIALS: file })?.token
}

describe('credentials values in one pass', () => {
  it('reads 100 KB of blanks inside a value in well under a second', () => {
    const gap = ' '.repeat(100_000)
    assert.ok(millis(() => read(`SKRIBLY_TRACKER_TOKEN=a${gap}b`)) < 1000)
    assert.ok(millis(() => read(`SKRIBLY_TRACKER_TOKEN="a${gap}b`)) < 1000)
  })

  it('still unquotes and drops a comment', () => {
    assert.equal(read('SKRIBLY_TRACKER_TOKEN="abc" x'), 'abc')
    assert.equal(read('SKRIBLY_TRACKER_TOKEN=abc # note'), 'abc')
    assert.equal(read('SKRIBLY_TRACKER_TOKEN=abc#note'), 'abc#note')
  })
})
