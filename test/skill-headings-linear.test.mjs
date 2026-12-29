/*
 * Tests that the plan-step, writing and report readers read headings and criteria in one pass. The patterns
 * `/^## (.+?)\s*$/`, `/^##\s+(.+?)\s*$/` and `/^\s*-\s+\[( |x|X)\]\s+(.+?)\s*$/` rescanned a long run of blanks:
 * 80 KB took 6 s to 19 s.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { stepHeadings } from '../skills/plan-step/scripts/plan-step.mjs'
import { listHeading } from '../skills/writing/scripts/check.mjs'
import { criterion } from '../skills/report/scripts/report.mjs'

const blanks = ' '.repeat(200_000)

describe('skill headings and criteria in one pass', () => {
  it('reads 200 KB of blanks in well under a second', () => {
    const started = Date.now()
    stepHeadings(`## a${blanks}x`)
    listHeading(`## a${blanks}x`)
    criterion(`- [ ] a${blanks}x`)
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps what the old patterns found', () => {
    assert.deepEqual(stepHeadings('# T\n## Goal  \n## Steps\t\nx\n##\n##  '), ['Goal', 'Steps', ' '])
    assert.equal(listHeading('## Words  '), 'Words')
    assert.equal(listHeading('##\tConstructions\r'), 'Constructions')
    assert.equal(listHeading('##  '), ' ')
    assert.equal(listHeading('## '), null)
    assert.deepEqual(criterion('  - [x] done  '), { mark: 'x', text: 'done' })
    assert.deepEqual(criterion('- [ ]  '), { mark: ' ', text: ' ' })
    assert.equal(criterion('- [ ] '), null)
    assert.equal(criterion('- [y] no'), null)
  })
})
