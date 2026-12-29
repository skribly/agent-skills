/*
 * Lesson scopes remove final slashes by reading from the end, in every copy of the lessons script.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const COPIES = [
  'shared/scripts/lessons.mjs',
  'skills/debug/scripts/lessons.mjs',
  'skills/gate-convention/scripts/lessons.mjs',
  'skills/learn/scripts/lessons.mjs',
  'skills/review/scripts/lessons.mjs',
  'skills/task/scripts/lessons.mjs',
  'skills/test-loop/scripts/lessons.mjs'
]

const readers = COPIES.map((file) => {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const code = source
    .slice(source.indexOf('export function normaliseScope('), source.indexOf('export function scopeProblem('))
    .replace('export function', 'function')
  return { file, read: new Function(`const DEFAULT_SCOPE = 'All';\n${code}\nreturn normaliseScope;`)() }
})

function earlier(scope) {
  const s = String(scope ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '')
  if (!s || s.toLowerCase() === 'all') return 'All'
  if (s.toLowerCase() === 'ci') return 'CI'
  return s
}

describe('slashes in lesson scopes', () => {
  it('normalises the same scopes as the earlier pattern in every copy', () => {
    const values = [undefined, null, '', ' ALL// ', './ci/', 'src\\app\\', './', '/', 12]
    for (const ending of ['', '/', '///', '//x', '//x///']) {
      values.push(`./src${ending}`, `  .\\src${ending}  `)
    }
    for (const { file, read } of readers) {
      for (const value of values) assert.equal(read(value), earlier(value), file)
    }
  })

  it('reads a long scope with many slashes in one pass', () => {
    const value = `src${'/'.repeat(100_000)}app`
    const started = Date.now()
    for (const { read } of readers) assert.ok(read(`${value}///`) === value)
    assert.ok(Date.now() - started < 1000)
  })
})
