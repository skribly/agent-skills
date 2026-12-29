/*
 * The documentation index removes final line endings from the end of the text:
 * the earlier pattern read a run of line endings again from every line ending.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyBlock, BEGIN, END } from '../cli/lib/docs-index.mjs'

describe('documentation index line endings in one pass', () => {
  it('keeps surrounding text and non-final carriage returns when removing the block', () => {
    assert.equal(
      applyBlock(`Before\r\n\n${BEGIN}\n${END}\r\n\nAfter\r\n`, []),
      'Before\n\nAfter\n'.replaceAll('\n', '\r\n')
    )
    assert.equal(applyBlock(`Before\r\r\n${BEGIN}\n${END}\nAfter\r`, []), 'Before\r\r\n\r\nAfter\r\r\n')
    assert.equal(applyBlock(`Before\n${BEGIN}\n${END}\n`, []), 'Before\n')
  })

  it('reads many line endings quickly', () => {
    const before = `a${'\n'.repeat(40_000)}b`
    const started = Date.now()
    assert.equal(applyBlock(`${before}\n${BEGIN}\n${END}`, []), `${before}\n`)
    assert.ok(Date.now() - started < 1000)
  })
})
