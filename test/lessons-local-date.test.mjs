/*
 * A saved lesson carries the day it was written. The default came from the UTC clock, so in a time zone east of UTC a
 * lesson saved shortly after midnight was dated yesterday, and west of UTC one saved shortly before midnight was dated
 * tomorrow.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { addLesson } from '../shared/scripts/lessons.mjs'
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

function saved(root) {
  addLesson(root, { source: 'test-loop', kind: 'pitfall', text: 'Run the focused test before the whole suite.' })
  return readFileSync(path.join(root, '.skribly', 'lessons.md'), 'utf8')
}

describe('the date of a saved lesson', () => {
  it('is the local day shortly after midnight east of UTC', () => {
    process.env.TZ = 'Europe/Warsaw'
    at('2026-12-14T23:30:00Z')
    assert.match(saved(sandbox().project), /2026-12-15/)
  })

  it('is the local day shortly before midnight west of UTC', () => {
    process.env.TZ = 'America/New_York'
    at('2026-12-15T03:30:00Z')
    assert.match(saved(sandbox().project), /2026-12-14/)
  })
})
