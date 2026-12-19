/*
 * `run-step tidy` suggests archiving a finished list as `.docs/archive/<date>-<name>`. The date came from the UTC clock,
 * so in a time zone east of UTC the suggestion shortly after midnight carried yesterday's date, and west of UTC shortly
 * before midnight tomorrow's date.
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { tidy } from '../skills/run-step/scripts/run-step.mjs'
import { initRepo, sandbox } from './helpers.mjs'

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

function repoWithFinishedList() {
  const box = sandbox()
  initRepo(box.project, box.env)
  mkdirSync(path.join(box.project, '.docs'), { recursive: true })
  writeFileSync(path.join(box.project, '.docs', 'TODO-old.md'), '- [x] done\n')
  return box.project
}

const details = (repo) =>
  tidy(repo)
    .map((r) => r.detail ?? '')
    .join('\n')

describe('the date in the archive suggestion of run-step tidy', () => {
  it('is the local day shortly after midnight east of UTC', () => {
    process.env.TZ = 'Europe/Warsaw'
    const repo = repoWithFinishedList()
    at('2026-12-14T23:30:00Z')
    assert.match(details(repo), /\.docs\/archive\/2026-12-15-/)
  })

  it('is the local day shortly before midnight west of UTC', () => {
    process.env.TZ = 'America/New_York'
    const repo = repoWithFinishedList()
    at('2026-12-15T03:30:00Z')
    assert.match(details(repo), /\.docs\/archive\/2026-12-14-/)
  })
})
