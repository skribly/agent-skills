/*
 * A live eval writes its summary to `<out>/<date>-<agent>.json`. The date came from the UTC clock, so in a time zone
 * east of UTC a run shortly after midnight was filed under yesterday, and west of UTC a run shortly before midnight
 * was filed under tomorrow.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { summarize } from '../cli/lib/evals-live.mjs'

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

describe('the date of a live eval summary', () => {
  it('is the local day shortly after midnight east of UTC', () => {
    process.env.TZ = 'Europe/Warsaw'
    at('2026-12-14T23:30:00Z')
    assert.equal(summarize([], { agent: 'claude' }).date, '2026-12-15')
  })

  it('is the local day shortly before midnight west of UTC', () => {
    process.env.TZ = 'America/New_York'
    at('2026-12-15T03:30:00Z')
    assert.equal(summarize([], { agent: 'claude' }).date, '2026-12-14')
  })
})
