/*
 * This file tests the per-command word files in cli/lang/<lang>/<group>.json: every group exists in both languages,
 * has the same keys and the same `{placeholders}` in each, so a Polish line never drops a value the English one shows.
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO } from './helpers.mjs'

const dir = (lang) => path.join(REPO, 'cli', 'lang', lang)
const group = (lang, name) => JSON.parse(readFileSync(path.join(dir(lang), name), 'utf8'))
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('command word files', () => {
  it('has the same group files in English and Polish', () => {
    assert.deepEqual(readdirSync(dir('pl')).sort(), readdirSync(dir('en')).sort())
  })

  for (const name of readdirSync(dir('en')).filter((n) => n.endsWith('.json'))) {
    it(`${name} has the same keys and placeholders in both languages`, () => {
      const en = group('en', name)
      const pl = group('pl', name)
      assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
      for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
    })
  }
})
