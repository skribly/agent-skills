/*
 * Tests the delete guard when git cannot count the tracked files a delete touches. The count came back as 0 when
 * `git ls-files` failed (for example an argument over the 128 KB limit of one argument), so a delete of tracked files
 * in bulk passed once one more path was long enough to make git fail. A failed count now asks, like a bulk delete.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { BULK, check } from '../shared/scripts/delete-guard.mjs'

const dir = mkdtempSync(path.join(tmpdir(), 'delete count '))
after(() => rmSync(dir, { recursive: true, force: true }))

const git = (...args) =>
  spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { encoding: 'utf8' })
git('init', '-q')
const names = Array.from({ length: BULK + 5 }, (_, i) => `f${i}.txt`)
for (const name of names) writeFileSync(path.join(dir, name), 'x')
git('add', '.')
git('commit', '-qm', 'files')

test('a bulk delete of tracked files asks', () => {
  assert.match(check(`rm ${names.join(' ')}`, { cwd: dir }), /tracked files/)
})

test('a bulk delete asks when git cannot take the paths either', () => {
  const reason = check(`rm ${names.join(' ')} ${'a'.repeat(200000)}`, { cwd: dir })
  assert.match(reason, /tracked files/)
})
