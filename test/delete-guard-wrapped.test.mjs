/*
 * Tests the delete guard on a wrapped command with very many parts. `xargs rm xargs rm ...` made the guard try every
 * later delete word as the start of the command and judge every remaining path again, so the time grew with the square
 * of the length: 14 KB took 44 seconds. The guard now tries 64 candidates and asks about a command with more. The limit
 * of ten seconds leaves room for a busy machine; the old code needed over forty.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check } from '../shared/scripts/delete-guard.mjs'

const at = { cwd: process.cwd(), count: () => 0 }

test('a wrapped command with hundreds of delete words is judged in seconds', () => {
  const started = Date.now()
  const reason = check('xargs rm '.repeat(800), at)
  assert.ok(Date.now() - started < 10000, `took ${Date.now() - started} ms`)
  assert.match(reason, /more parts than the guard reads/)
})

test('a short wrapped command is read as before', () => {
  assert.equal(check('xargs rm a.txt b.txt', at), null)
  assert.match(check('xargs rm -rf build', at), /xargs/)
  assert.match(check('sudo -u root env X=1 rm -rf /', at), /root/)
})
