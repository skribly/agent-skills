/*
 * Tests that plan-step checks the header line of a step file in one pass. `/^Status: .*Track: .*Needs: .*Repositories: .*Decisions used: /m`
 * rescanned a line with many `Track: ` labels: 80 KB took a few seconds.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hasHeaderLine } from '../skills/plan-step/scripts/plan-step.mjs'

describe('plan-step header line in one pass', () => {
  it('reads a line with 200 KB of labels in well under a second', () => {
    const started = Date.now()
    hasHeaderLine(`Status: ${'Track: '.repeat(30_000)}`)
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps the answer of the old pattern', () => {
    assert.equal(
      hasHeaderLine('# F1\nStatus: draft Track: build Needs: none Repositories: core Decisions used: D1\n'),
      true
    )
    assert.equal(hasHeaderLine('Status: draft Track: build Needs: none Repositories: core Decisions used:'), false)
    assert.equal(hasHeaderLine('Status: draft\nTrack: build Needs: none Repositories: core Decisions used: D1'), false)
    assert.equal(hasHeaderLine('x Status: a Track: b Needs: c Repositories: d Decisions used: e'), false)
  })
})
