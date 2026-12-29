/*
 * parsePerson reads an author string in one pass: `^\s*([^<(]+?)\s*(?:<([^>]+)>)?\s*(?:\(([^)]+)\))?\s*$` took about
 * 80 s for 1000 blanks followed by `<`.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parsePerson } from '../cli/lib/plugins.mjs'

describe('parsePerson in one pass', () => {
  it('reads the name, the email and the url as before', () => {
    assert.deepEqual(parsePerson('Ann Smith <ann@example.com> (https://example.com)'), {
      name: 'Ann Smith',
      email: 'ann@example.com',
      url: 'https://example.com'
    })
    assert.deepEqual(parsePerson('  Ann  '), { name: 'Ann' })
    assert.deepEqual(parsePerson('Ann (https://example.com)'), { name: 'Ann', url: 'https://example.com' })
    assert.deepEqual(parsePerson('  <ann@example.com>'), { name: ' ', email: 'ann@example.com' })
    assert.deepEqual(parsePerson('   '), { name: ' ' })
    assert.deepEqual(parsePerson('Ann (https://example.com) <ann@example.com>'), {
      name: 'Ann (https://example.com) <ann@example.com>'
    })
    assert.deepEqual(parsePerson('<ann@example.com>'), { name: '<ann@example.com>' })
    assert.deepEqual(parsePerson({ name: 'Ann', url: 'https://example.com' }), {
      name: 'Ann',
      url: 'https://example.com'
    })
  })

  it('reads 20 KB of blanks followed by < in well under a second', () => {
    const started = Date.now()
    parsePerson(`Ann${' '.repeat(20_000)}<`)
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`)
  })
})
