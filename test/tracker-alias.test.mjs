/*
 * canonicalTracker (skills/task/scripts/lib/ref.mjs) turns a tracker alias into the tracker's name. A name such as
 * `constructor` or `toString` must stay the name the person gave, so that the "unknown tracker" message shows it.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalTracker, RefError, resolveRef } from '../skills/task/scripts/lib/ref.mjs'

test('canonicalTracker maps the known alias and keeps other names', () => {
  assert.equal(canonicalTracker('skryba'), 'skribly')
  assert.equal(canonicalTracker('Jira'), 'Jira')
  assert.equal(canonicalTracker(undefined), undefined)
})

test('canonicalTracker keeps a name that is a property of Object.prototype', () => {
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
    assert.equal(canonicalTracker(name), name)
  }
})

test('an unknown tracker named like a property of Object.prototype is named in the error', () => {
  assert.throws(
    () => resolveRef('ABC-1', { tracker: 'constructor' }),
    (error) => error instanceof RefError && error.message.startsWith('unknown tracker "constructor"')
  )
})
