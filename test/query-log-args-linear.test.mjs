/*
 * The query log removes argument suffixes by looking only after the last line separator.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { extract } from '../skills/perf-backend/scripts/query-log.mjs'

const earlier = (sql) => {
  sql = sql.replace(/;\s*args=.*$/, '')
  const LINE_END = /[\n\r\u2028\u2029]/
  let lastEnd = sql.length - 1
  while (lastEnd >= 0 && !LINE_END.test(sql[lastEnd])) lastEnd -= 1
  let at = 0
  while (at < sql.length) {
    if (!/\s/.test(sql[at])) {
      at += 1
      continue
    }
    const start = at
    while (at < sql.length && /\s/.test(sql[at])) at += 1
    if (at > lastEnd && /^(args|params|bindings)[=:]/i.test(sql.slice(at, at + 9))) return sql.slice(0, start).trim()
  }
  return sql.trim()
}

describe('argument suffixes in query logs', () => {
  it('removes the same suffixes as the earlier pattern', () => {
    const parts = ['a', ';', ' ', '\r', '\u2028', '\u2029', 'args=', ' params=', 'ARGS=', '\t']
    let seed = 126
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = 'SELECT a'
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const input = text.trim()
      const sql = input.slice(0, input.split('\n')[0].length)
      assert.equal(extract(input)[0].sql, earlier(sql), JSON.stringify(input))
    }
    assert.equal(extract('SELECT a; args=[1]')[0].sql, 'SELECT a')
  })

  it('reads a long query with many argument markers in one pass', () => {
    const prefix = `SELECT a${';args=1'.repeat(100_000)}\u2028`
    const started = Date.now()
    assert.equal(extract(`${prefix};args=2`)[0].sql === prefix.trim(), true)
    assert.ok(Date.now() - started < 1000)
  })
})
