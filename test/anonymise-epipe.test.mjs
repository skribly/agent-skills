/*
 * Tests that anonymise-db judges psql by its exit code when psql ends before it reads all of its input. Such a run
 * leaves EPIPE on the pipe, and the tool read that as "psql could not start", so a run that went through failed.
 * The stand-in for psql is a shell script, and the tool needs the iterator methods of Node 22, so Windows and Node 20
 * skip these tests.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../.tools/anonymise-db.mjs', import.meta.url))
const subjects = [{ module: 'people', tables: [{ name: 'people.people', columns: { email: 'email' } }] }]

const runWith = (code) => {
  const dir = mkdtempSync(join(tmpdir(), 'anonymise epipe '))
  try {
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(subjects))
    mkdirSync(join(dir, 'bin'))
    writeFileSync(join(dir, 'bin/psql'), `#!/bin/sh\nexit ${code}\n`)
    chmodSync(join(dir, 'bin/psql'), 0o755)
    return spawnSync(
      process.execPath,
      [script, '--manifest', 'manifest.json', '--database', 'postgres://localhost/app'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}` }
      }
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const skip =
  process.platform === 'win32'
    ? 'the stand-in for psql is a shell script'
    : typeof globalThis.Iterator?.prototype?.toArray !== 'function' && 'anonymise-db needs Node 22'

describe('anonymise-db and a psql that does not read its input', { skip }, () => {
  it('accepts a psql that ends with 0 before it reads its input', () => {
    const result = runWith(0)
    assert.doesNotMatch(result.stderr, /could not start/)
    assert.equal(result.status, 0)
  })

  it('reports the exit code of a psql that ends with 3 before it reads its input', () => {
    const result = runWith(3)
    assert.doesNotMatch(result.stderr, /could not start/)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /psql exited with 3/)
  })
})
