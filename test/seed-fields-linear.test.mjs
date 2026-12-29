/*
 * Seed files read organisation and interface field names in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/seed/scripts/seed.mjs', import.meta.url), 'utf8')
const start = source.indexOf('const FIELD_LINE_END')
const end = source.indexOf('export function readIdentity(', start)
if (start < 0 || end < 0) throw new Error('Could not read the seed field reader')
const fieldEntries = new Function(`${source.slice(start, end)}
return fieldEntries`)()

const earlierOrgs = (text) => [...text.matchAll(/^\s*(\w+)\s*:/gm)].map((m) => [m[1], undefined])
const earlierFields = (text) => [...text.matchAll(/^\s*(\w+)(\?)?:/gm)].map((m) => [m[1], m[2]])

describe('fields in seed files', () => {
  it('reads the same organisations and fields as the earlier patterns', () => {
    const parts = ['a', '_', '1', '?', ':', ' ', '\t', '\n', '\r', '\u2028', '\u2029', ',']
    let seed = 141
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(fieldEntries(text, false), earlierOrgs(text), JSON.stringify(text))
      assert.deepEqual(fieldEntries(text, true), earlierFields(text), JSON.stringify(text))
    }
    assert.deepEqual(fieldEntries('  id: string;\n  name?: string;', true), [
      ['id', undefined],
      ['name', '?']
    ])
    assert.equal(source.includes('fieldEntries(block[1], false)'), true)
    assert.equal(source.includes('fieldEntries(iface[1], true)'), true)
  })

  it('reads a seed file with many blank lines in one pass', () => {
    const text = `${'\n'.repeat(150_000)}last: value`
    const started = Date.now()
    assert.deepEqual(fieldEntries(text, false), [['last', undefined]])
    assert.deepEqual(fieldEntries(text, true), [['last', undefined]])
    assert.ok(Date.now() - started < 1000)
  })
})
