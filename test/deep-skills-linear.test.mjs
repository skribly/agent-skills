/*
 * Every reader of the deeper skills stays fast on hostile input: long lines of one repeated piece (blanks, brackets,
 * quotes, half a statement) and many such lines. The limit is generous, a reader that rescans needs far longer.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { surfaceOf } from '../shared/scripts/surface.mjs'
import { smells } from '../shared/scripts/test-smells.mjs'
import { callsIn } from '../skills/api-tests/scripts/api-coverage.mjs'
import { parseSchema } from '../skills/data-modeling/scripts/schema-check.mjs'
import { parseTrace } from '../skills/debug/scripts/trace.mjs'
import { parseIgnore } from '../skills/docker/scripts/docker-context.mjs'
import { mask, parseNotes } from '../skills/incident/scripts/timeline.mjs'
import { audit } from '../skills/observability/scripts/log-audit.mjs'
import { parse } from '../skills/perf-backend/scripts/explain.mjs'
import { parsePlan } from '../skills/plan/scripts/plan.mjs'
import { runCheck } from '../skills/prompt-evals/scripts/grade.mjs'
import { shapeOf } from '../skills/refactor/scripts/hotspots.mjs'
import { leftovers } from '../skills/review/scripts/diff-map.mjs'
import { scan } from '../skills/security-audit/scripts/code-patterns.mjs'
import { hintsOf } from '../skills/spec/scripts/spec.mjs'

const PIECES = [
  ' ', '\t', '(', '((', '"', '`', "'", '{', '[', '/*', '--', '- ', '1', '1.', 'a', 'a ', 'a.', 'a(', '0:0', '#', '|', '*', '\\',
  '$_', 'SELECT ', 'query("', 'exec(`', 'token', 'password=', 'token ', 'Authorization: ', 'bearer ', 'bearer:', 'authorization ', 'authorization basic ', 'authorization hmac-', 'cookie', 'a://', 'eyJaaaaa.', '--token ', 'password is ', '\\"password\\":\\"', 'password=\\"', '\\"', 'md5(', 'catch (e) {', 'console.log(', 'logger.info("', 'export const a = (',
  "test('", 'expect(', 'CREATE TABLE a (', 'REFERENCES a (', 'ALTER TABLE ', '    at a (', 'File "', '#0 ', 'Seq Scan on a  (', 'rows=', '- `a/', 'Check: ', '1. a - ', '1,000'
] // prettier-ignore
const lined = (text) => text.split('\n').map((t, i) => ({ line: i + 1, text: t }))
const reads = (file) => (text) => ({ file, text, lines: lined(text), whole: true })
const quiet = (f) => (text) => {
  try {
    f(text)
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw error
  }
}
const READERS = {
  surface: (t) => ['a.ts', 'a.py', 'a.php', 'a.go', 'a.java', 'a.rb', 'a.rs'].forEach((f) => surfaceOf(f, t)),
  'test-smells': (t) => ['a.test.ts', 'test_a.py', 'a_test.go', 'ATest.php'].forEach((f) => smells(reads(f)(t))),
  'api-coverage': callsIn,
  'schema-check': parseSchema,
  trace: parseTrace,
  'docker-context': parseIgnore,
  timeline: (t) => [parseNotes(t, { date: '2026-05-04' }), mask(t)],
  'log-audit': (t) => ['a.js', 'a.py', 'a.php', 'a.java'].forEach((f) => audit(reads(f)(t))),
  explain: parse,
  plan: parsePlan,
  spec: (t) => hintsOf(`## Scope\n${t}\n## Touches\n${t}\n## Phases\n### a\n${t}\n`, '.'),
  grade: (t) => [{ number: { value: 1 } }, { json: true }, { contains: 'x' }].forEach((c) => runCheck(c, t)),
  hotspots: shapeOf,
  'diff-map': (t) => leftovers('a.js', lined(t)),
  'code-patterns': (t) => ['a.js', 'a.py', 'a.php', 'a.java', 'a.rb', 'a.html'].forEach((f) => scan(reads(f)(t)))
}

describe('the readers of the deeper skills are linear', () => {
  for (const [name, read] of Object.entries(READERS))
    it(name, () => {
      for (const piece of PIECES) {
        const long = piece.repeat(Math.ceil(60000 / piece.length))
        const many = `${piece.repeat(20)}x\n`.repeat(400)
        for (const [kind, text] of [
          ['one long line', long],
          ['many lines', many]
        ]) {
          const start = performance.now()
          quiet(read)(text)
          const ms = performance.now() - start
          assert.ok(ms < 1500, `${JSON.stringify(piece)}, ${kind}: ${Math.round(ms)} ms`)
        }
      }
    })
})
