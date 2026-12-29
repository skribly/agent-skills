/*
 * Query logs lose their parameter lists by reading each run of white space once.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { extract } from '../skills/perf-backend/scripts/query-log.mjs'

const source = readFileSync(new URL('../skills/perf-backend/scripts/query-log.mjs', import.meta.url), 'utf8')
const withoutBindings = new Function(
  `${source.slice(source.indexOf('const BINDING ='), source.indexOf('export function extract'))}
return withoutBindings`
)()

describe('parameters in query logs', () => {
  it('removes the same parameters as the earlier pattern', () => {
    const parts = [
      'a',
      ' ',
      '  ',
      '\t',
      '\u00a0',
      '\u2028',
      '\u2029',
      '\r',
      'args=',
      'ARGS:',
      'params=',
      'bindings:',
      'args',
      '=',
      ';',
      'İ',
      'ſ',
      'b\u0130ndings='
    ]
    let seed = 11
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = 'SELECT a'
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const expected = text.replace(/\s+(args|params|bindings)[=:].*$/i, '')
      assert.equal(withoutBindings(text), expected, JSON.stringify(text))
    }
    assert.deepEqual(extract('SELECT a FROM t args=[1]'), extract('SELECT a FROM t'))
  })

  it('reads a long query with many spaces in one pass', () => {
    const text = `SELECT a${' '.repeat(100_000)}FROM t`
    const started = Date.now()
    assert.equal(withoutBindings(text), text)
    assert.equal(withoutBindings(`${text} params=[1]`), text)
    assert.ok(Date.now() - started < 1000)
  })
})
