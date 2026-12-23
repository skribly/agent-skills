/*
 * A report from a review or an audit may hold a line with a long run of blanks. The verdict line, a review line and a
 * table row are read in one pass: 100 KB of blanks inside a line is read in well under a second, and the rows still
 * give the same findings.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseReport as shared } from '../shared/scripts/findings.mjs'
import { parseReport as review } from '../skills/review/scripts/findings.mjs'
import { parseReport as audit } from '../skills/security-audit/scripts/findings.mjs'

const gap = ' '.repeat(100_000)
const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('findings report in one pass', () => {
  for (const [name, parse] of [
    ['shared', shared],
    ['review', review],
    ['security-audit', audit]
  ]) {
    it(`${name}: reads long blank runs in a verdict, a review line and a table row`, () => {
      assert.ok(millis(() => parse(`verdict: a${gap}b`)) < 1000)
      assert.ok(millis(() => parse(`[high] a.ts:1 text${gap}more`)) < 1000)
      assert.ok(millis(() => parse(`| high | a.ts:1 | text${gap}more | ev | fix |`)) < 1000)
    })

    it(`${name}: still reads the rows`, () => {
      const out = parse(
        'verdict: ship it  \n[high] src/a.ts:3 leaks a key -> rotate it  \n| low | src/b.ts:9 | odd name | evidence | rename |\n|  | a | b | c |\n| high | x | y |'
      )
      assert.equal(out.verdict, 'ship it')
      assert.equal(out.findings.length, 2)
      assert.equal(out.findings[0].fix, 'rotate it')
      assert.equal(out.findings[1].message, 'odd name (evidence)')
      assert.equal(out.findings[1].fix, 'rename')
    })
  }
})
