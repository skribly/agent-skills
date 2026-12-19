/*
 * Tests of the date of the nightly report (templates/nightly/nightly-report.mjs): the report is named and headed by the
 * local day of the run, not by the UTC day, so a run after local midnight in a time zone east of UTC gets that day.
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { nightly } from '../templates/nightly/nightly-report.mjs'
import { sandbox } from './helpers.mjs'

function inZone(zone, run) {
  const before = process.env.TZ
  process.env.TZ = zone
  try {
    return run()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}

function reportAt(zone, iso) {
  const box = sandbox()
  const dir = path.join(box.dir, 'shop')
  mkdirSync(dir)
  return inZone(zone, () => nightly({ dir, now: new Date(iso), timeout: 1500 }).date)
}

describe('nightly report date', () => {
  it('is the local day after local midnight east of UTC', () => {
    assert.equal(reportAt('Europe/Warsaw', '2026-12-14T23:30:00Z'), '2026-12-15')
  })

  it('is the local day before local midnight west of UTC', () => {
    assert.equal(reportAt('America/New_York', '2026-12-15T03:30:00Z'), '2026-12-14')
  })
})
