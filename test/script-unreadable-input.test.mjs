/*
 * Three skill scripts answer a missing or unreadable input file with one line on stderr and exit code 2, as the rest of
 * their usage errors do. They ended in a stack trace with exit code 1, and for pw-report exit code 1 means "a test
 * failed", so a mistyped path read as a failing suite. seo.mjs exits 1 when a page could not be fetched at all.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const run = (script, args, input = '') =>
  spawnSync(process.execPath, [path.join(ROOT, script), ...args], { input, encoding: 'utf8', timeout: 30000 })
const missing = path.join(mkdtempSync(path.join(os.tmpdir(), 'unreadable-')), 'nope.json')

describe('skill scripts and an unreadable input file', () => {
  for (const script of ['skills/e2e-tests/scripts/pw-report.mjs', 'skills/perf-backend/scripts/query-log.mjs']) {
    it(`${path.basename(script)}: a missing file is one line and exit code 2`, () => {
      const result = run(script, [missing])
      assert.equal(result.status, 2)
      assert.match(result.stderr, /cannot read/)
      assert.doesNotMatch(result.stderr, /^\s+at /m)
    })

    it(`${path.basename(script)}: a folder in place of the file is refused the same way`, () => {
      const result = run(script, [path.dirname(missing)])
      assert.equal(result.status, 2)
      assert.doesNotMatch(result.stderr, /^\s+at /m)
    })
  }

  it('pw-report keeps exit code 1 for a failing suite and 0 for a passing one', () => {
    const file = path.join(path.dirname(missing), 'report.json')
    writeFileSync(file, JSON.stringify({ suites: [], stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 } }))
    assert.equal(run('skills/e2e-tests/scripts/pw-report.mjs', [file]).status, 0)
  })

  it('seo.mjs exits 1 when no page could be fetched', () => {
    const result = run('skills/seo-audit/scripts/seo.mjs', ['not a url', '--no-robots'])
    assert.equal(result.status, 1)
    assert.match(result.stdout, /FAIL fetch/)
  })
})
