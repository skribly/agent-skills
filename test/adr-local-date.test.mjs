/*
 * A new ADR gets today's date. The default came from the UTC clock, so in a time zone east of UTC an ADR written
 * shortly after midnight was dated yesterday, and west of UTC one written shortly before midnight was dated tomorrow.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { create } from '../skills/adr/scripts/adr.mjs'
import { sandbox } from './helpers.mjs'

const zone = process.env.TZ
const RealDate = Date
afterEach(() => {
  globalThis.Date = RealDate
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

function at(iso) {
  const fixed = new RealDate(iso).getTime()
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]))
    }
    static now() {
      return fixed
    }
  }
}

describe('the date of a new ADR', () => {
  it('is the local day shortly after midnight east of UTC', () => {
    process.env.TZ = 'Europe/Warsaw'
    at('2026-12-14T23:30:00Z')
    const dir = path.join(sandbox().project, 'adr')
    const file = create(dir, 'Use the local day')
    assert.match(readFileSync(file, 'utf8'), /^date: 2026-12-15$/m)
  })

  it('is the local day shortly before midnight west of UTC', () => {
    process.env.TZ = 'America/New_York'
    at('2026-12-15T03:30:00Z')
    const dir = path.join(sandbox().project, 'adr')
    const file = create(dir, 'Use the local day')
    assert.match(readFileSync(file, 'utf8'), /^date: 2026-12-14$/m)
  })
})
