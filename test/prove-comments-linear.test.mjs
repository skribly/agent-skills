/*
 * Tests that prove-tests tells a trivial line in one pass. `/^\s*(\/\/.*|#(?!\[).*|\/?\*.*|<!--.*-->|)\s*$/` rescanned a
 * line that starts with `/*` and holds a long run of blanks: 80 KB took about 6 s.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { trivial, trivialLine } from '../skills/prove-tests/scripts/prove.mjs'

describe('prove-tests trivial lines in one pass', () => {
  it('reads a line with 200 KB of blanks in well under a second', () => {
    const started = Date.now()
    trivialLine(`/*${' '.repeat(200_000)}x`)
    trivialLine(`<!--${'-'.repeat(200_000)}x`)
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps the answer of the old pattern', () => {
    assert.equal(trivial(['', '   ', '// note', '# note', '#[attr]', '/* block */', '* doc', '<!-- c -->  ']), false)
    assert.equal(trivial(['', '   ', '// note', '# note', '/* block */', '* doc', '<!-- c -->  ']), true)
    assert.equal(trivialLine('<!---->'), true)
    assert.equal(trivialLine('<!--->'), false)
    assert.equal(trivialLine('<!-- a --> b'), false)
    assert.equal(trivialLine('code'), false)
  })
})
