/*
 * Requirement lines are split before hash options in one pass, reading each run of white space once.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { requirement } from '../skills/vet-dependency/scripts/manifests.mjs'

const source = readFileSync(new URL('../skills/vet-dependency/scripts/manifests.mjs', import.meta.url), 'utf8')
const splitOptions = new Function(
  'OPTION_SPACE',
  `${source.slice(source.indexOf('function splitOptions('), source.indexOf('export function requirement('))}
return splitOptions`
)(/\s/)

const HASH = `sha256:${'a'.repeat(64)}`

describe('hash options of dependency requirements', () => {
  it('splits at the same places as the earlier pattern', () => {
    const parts = ['a', ' ', '\t', '\n', '\u00a0', '-', '--', '--hash', '=']
    let seed = 116
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = ''
      const length = random(18)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(splitOptions(text), text.split(/\s+(?=--)/), JSON.stringify(text))
    }
  })

  it('reads requirements with hashes and rejects unknown options', () => {
    assert.deepEqual(requirement(`example==1.0 --hash=${HASH}\t--hash ${HASH}`), {
      name: 'example',
      version: '1.0',
      from: 'registry',
      spec: `example==1.0 --hash=${HASH}\t--hash ${HASH}`
    })
    assert.equal(requirement('example-- --unknown').from, 'other')
    assert.equal(requirement('example -- --hash=bad').from, 'other')
  })

  it('reads a long requirement with many spaces in one pass', () => {
    const started = Date.now()
    const result = requirement(`example==1.0${' '.repeat(19000)}--hash=${HASH}`)
    assert.equal(result.version, '1.0')
    const long = `1.0${' '.repeat(100_000)}x`
    assert.equal(splitOptions(long).length, 1)
    assert.ok(Date.now() - started < 1000)
  })
})
