/*
 * The guard hook still refuses a forbidden action when the script sits in a folder whose path a file URL has to
 * escape (a space in the home folder) or is reached through a symbolic link. It once compared its address with an unescaped `file://` string, so there it
 * never ran, read nothing and let every action through with exit code 0.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/scripts/guard.mjs')

describe('guard hook in a folder with a space in its path', () => {
  it('denies a direct push to main with exit code 2', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'guard space '))
    try {
      const folder = path.join(base, 'Jane Doe', 'hooks')
      mkdirSync(folder, { recursive: true })
      const copy = path.join(folder, 'guard.mjs')
      copyFileSync(source, copy)
      const run = spawnSync(process.execPath, [copy, '--agent', 'claude', '--branch', 'develop'], {
        input: JSON.stringify({
          cwd: '/workspace/demo-repo',
          tool_name: 'Bash',
          tool_input: { command: 'git push origin main' }
        }),
        encoding: 'utf8'
      })
      assert.equal(run.status, 2, run.stderr)
      assert.match(run.stderr, /direct push to main/iu)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('denies a direct push to main when the folder is reached through a symbolic link', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'guard link '))
    try {
      const real = path.join(base, 'real hooks')
      mkdirSync(real)
      copyFileSync(source, path.join(real, 'guard.mjs'))
      symlinkSync(real, path.join(base, 'linked hooks'))
      const run = spawnSync(
        process.execPath,
        [path.join(base, 'linked hooks', 'guard.mjs'), '--agent', 'claude', '--branch', 'develop'],
        {
          input: JSON.stringify({
            cwd: '/workspace/demo-repo',
            tool_name: 'Bash',
            tool_input: { command: 'git push origin main' }
          }),
          encoding: 'utf8'
        }
      )
      assert.equal(run.status, 2, run.stderr)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
