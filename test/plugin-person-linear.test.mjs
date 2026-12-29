/*
 * `parsePerson` reads the author of package.json for the plugin manifests. The pattern
 * `^\s*([^<(]+?)\s*(?:<([^>]+)>)?\s*(?:\(([^)]+)\))?\s*$` took 82 s for 1 KB of blanks; the scan reads 100 KB in
 * milliseconds and gives the same name, email and url.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parsePerson } from '../cli/lib/plugins.mjs'

const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('plugin author in one pass', () => {
  it('reads 100 KB of blanks in well under a second', () => {
    const gap = ' '.repeat(100_000)
    assert.ok(millis(() => parsePerson(`a${gap}b`)) < 1000)
    assert.ok(millis(() => parsePerson(` ${gap}<x>`)) < 1000)
    assert.ok(millis(() => parsePerson(`a <${gap}>`)) < 1000)
    assert.ok(millis(() => parsePerson(`a (${gap})`)) < 1000)
  })

  it('keeps the name, email and url the old pattern gave', () => {
    assert.deepEqual(parsePerson('Ann <a@b.c> (https://x.test)'), {
      name: 'Ann',
      email: 'a@b.c',
      url: 'https://x.test'
    })
    assert.deepEqual(parsePerson('  Ann (https://x.test)  '), { name: 'Ann', url: 'https://x.test' })
    assert.deepEqual(parsePerson(' <x>'), { name: ' ', email: 'x' })
    assert.deepEqual(parsePerson(' \t'), { name: '\t' })
    assert.deepEqual(parsePerson('<x>'), { name: '<x>' })
    assert.deepEqual(parsePerson({ name: 'Ann' }), { name: 'Ann' })
  })
})
