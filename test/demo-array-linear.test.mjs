/*
 * The application reference finds demo arrays by checking each assignment once.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { demoArray } from '../shared/scripts/app-reference.mjs'

const source = readFileSync(new URL('../shared/scripts/app-reference.mjs', import.meta.url), 'utf8')

const demoStart = new Function(
  `${source.slice(source.indexOf('const DEMO_PREFIX'), source.indexOf('export function demoArray('))}
return demoStart`
)()

const earlier = (text) => text.search(/export const DEMO_\w+[^=]*=\s*Object\.freeze\(\[/)

describe('demo arrays in the application reference', () => {
  it('finds the same arrays as the earlier pattern', () => {
    const parts = ['export const DEMO_', 'A', '_', ' ', '!', '=', '\n', 'Object.freeze([', "'x'", '])']
    let seed = 135
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.equal(demoStart(text), earlier(text), JSON.stringify(text))
    }
    assert.equal(demoArray("export const DEMO_ITEMS = Object.freeze(['a']);")?.name, 'DEMO_ITEMS')
  })

  it('keeps the copies of the application reference the same', () => {
    for (const skill of ['seed', 'slice']) {
      assert.equal(
        readFileSync(new URL(`../skills/${skill}/scripts/app-reference.mjs`, import.meta.url), 'utf8'),
        source
      )
    }
  })

  it('reads a long source with many demo declarations in linear time', () => {
    const prefix = 'export const DEMO_A '.repeat(100_000)
    const started = Date.now()
    const found = demoArray(`${prefix}= Object.freeze(['a'])`)
    assert.equal(found?.start, 0)
    assert.equal(demoArray(prefix), null)
    assert.ok(Date.now() - started < 1000)
  })
})
