/*
 * Tests of the message functions text() of cli/lib/lang.mjs and skills/task/scripts/lib/lang.mjs and detectText() of
 * shared/scripts/project.mjs and its copy in skills/project: a place such as {constructor} or {toString} that the values
 * do not have is not replaced by the text of an Object.prototype function, and places the values have are still filled.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { text as cliText } from '../cli/lib/lang.mjs'
import { detectText as sharedDetectText } from '../shared/scripts/project.mjs'
import { detectText as skillDetectText } from '../skills/project/scripts/project.mjs'
import { text as taskText } from '../skills/task/scripts/lib/lang.mjs'

const cases = [
  ['cli text', cliText],
  ['shared detectText', sharedDetectText],
  ['project skill detectText', skillDetectText],
  ['task text', taskText]
]

describe('message places named like Object.prototype properties', () => {
  for (const [name, make] of cases) {
    it(`${name} does not put Object.prototype function text into a place`, () => {
      const say = make('en')
      const out = say('probe.{constructor} and {toString} and {hasOwnProperty}')
      assert.ok(!out.includes('[native code]'), out)
    })

    it(`${name} still fills places the values have`, () => {
      const say = make('en')
      assert.equal(say('probe.{count} of {total}', { count: 1, total: 2 }).includes('1 of 2'), true)
    })
  }
})
