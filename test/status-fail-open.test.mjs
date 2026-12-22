/*
 * Tests the release preflight, the run-step guard and the docs-sync file list when `git status` fails. They read an
 * empty answer as a clean tree, so a repository whose index is damaged passed the "clean tree" gate. A failed status is
 * now a failed check.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { changedFiles } from '../skills/docs-sync/scripts/docs-sync.mjs'
import { checks } from '../skills/release/scripts/release.mjs'
import { guard } from '../skills/run-step/scripts/run-step.mjs'

const dir = mkdtempSync(path.join(tmpdir(), 'status fail '))
after(() => rmSync(dir, { recursive: true, force: true }))

const git = (...args) =>
  spawnSync(
    'git',
    ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'init.defaultBranch=develop', ...args],
    {
      encoding: 'utf8'
    }
  )
git('init', '-q')
writeFileSync(path.join(dir, 'VERSION'), '1.0.0\n')
writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [Unreleased]\n\n- thing\n')
git('add', '.')
git('commit', '-qm', 'start')

test('a clean repository passes the gates', () => {
  assert.ok(checks(dir, '1.0.1').find((c) => c.name === 'clean tree').ok)
  assert.deepEqual(guard(dir), [])
})

test('a damaged index fails the gates instead of reading as clean', () => {
  writeFileSync(path.join(dir, '.git', 'index'), 'not an index')
  assert.equal(git('status', '--porcelain').status !== 0, true)
  assert.equal(checks(dir, '1.0.1').find((c) => c.name === 'clean tree').ok, false)
  assert.ok(guard(dir).some((p) => /git status failed/.test(p)))
  assert.throws(() => changedFiles(dir, 'develop'), /git status/)
})
