/*
 * An ADR saved with Windows line endings (a checkout with `core.autocrlf`) reads as the same ADR: its front matter, its
 * title and its sections are found and the rule check gives the same answer as for the file with LF line endings.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BUILTIN_TEMPLATE, parseAdr, problems, statusOf } from '../skills/adr/scripts/adr.mjs'

const decided = BUILTIN_TEMPLATE.replace(/TODO[^\n]*/g, (m) =>
  m.startsWith('TODO: high') ? 'high, measured twice' : 'a check in CI, test/boundary.test.ts as the fitness function'
).replace(/^status: .*$/m, 'status: accepted')

describe('adr parsing with CRLF line endings', () => {
  it('reads the front matter, title and sections of a CRLF file like the LF file', () => {
    const crlf = decided.replace(/\n/g, '\r\n')
    assert.deepEqual(parseAdr(crlf), parseAdr(decided))
    assert.equal(statusOf(crlf), 'accepted')
  })

  it('gives the same problems for both line endings', () => {
    assert.deepEqual(problems(decided.replace(/\n/g, '\r\n')), problems(decided))
    assert.deepEqual(problems(BUILTIN_TEMPLATE.replace(/\n/g, '\r\n')), problems(BUILTIN_TEMPLATE))
  })
})
