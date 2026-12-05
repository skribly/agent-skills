/*
 * Tests of `agent-skills uninstall --gone`: it forgets the recorded installs of every project folder that no longer
 * exists, keeps the entries of projects that exist and of the user scope, writes nothing with --dry-run, refuses the
 * options that would make it ambiguous, speaks Polish with --lang pl, and leaves doctor without the
 * "no longer exists" problem.
 */

import assert from 'node:assert/strict'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { forgetGone, install, readRecord } from '../cli/lib/installer.mjs'
import { cli, sandbox } from './helpers.mjs'

const setUp = (box) => {
  const kept = path.join(box.dir, 'kept')
  const gone = path.join(box.dir, 'gone')
  for (const dir of [kept, gone]) {
    mkdirSync(dir, { recursive: true })
    install({ targets: ['claude'], scope: 'project', project: dir, skills: ['task', 'commit'], env: box.env })
  }
  install({ targets: ['codex'], scope: 'user', skills: ['task'], env: box.env })
  rmSync(gone, { recursive: true, force: true })
  return { kept, gone }
}

const roots = (env) => [...new Set(readRecord(env).entries.map((e) => `${e.scope}:${path.basename(e.root)}`))].sort()

describe('uninstall --gone', () => {
  it('forgets only the projects that no longer exist, and nothing with --dry-run', () => {
    const box = sandbox()
    try {
      const { gone } = setUp(box)
      const before = roots(box.env)
      assert.equal(before.length, 3)
      const dry = forgetGone({ dryRun: true, env: box.env })
      assert.deepEqual(dry.roots, [{ root: gone, count: 2 }])
      assert.deepEqual(roots(box.env), before)
      const result = forgetGone({ env: box.env })
      assert.equal(result.forgotten, dry.forgotten)
      assert.ok(result.forgotten >= 2)
      assert.deepEqual(
        roots(box.env),
        before.filter((r) => r !== 'project:gone')
      )
      assert.deepEqual(forgetGone({ env: box.env }).roots, [])
    } finally {
      box.cleanup()
    }
  })

  it('prints each forgotten project, in Polish too, and clears the doctor problem', () => {
    const box = sandbox()
    try {
      setUp(box)
      const doctorBefore = cli(['doctor', '--json'], { env: box.env })
      assert.match(doctorBefore.stdout, /no longer exists/)
      const pl = cli(['uninstall', '--gone', '--dry-run', '--lang', 'pl'], { env: box.env })
      assert.equal(pl.code, 0, pl.out)
      assert.match(pl.stdout, /^Próba: uninstall --gone · zapomnienie projektów/m)
      assert.match(pl.stdout, /^- .*gone \(zapomniane skille: 2\)$/m)
      const en = cli(['uninstall', '--gone'], { env: box.env })
      assert.equal(en.code, 0, en.out)
      assert.match(en.stdout, /^- .*gone \(2 skill\(s\) forgotten\)$/m)
      assert.match(en.stdout, /^1 project\(s\) forgotten; nothing on disk was touched\.$/m)
      const again = cli(['uninstall', '--gone'], { env: box.env })
      assert.match(again.stdout, /^every recorded project still exists$/m)
      assert.doesNotMatch(cli(['doctor', '--json'], { env: box.env }).stdout, /no longer exists/)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a target, a skill list or a project beside --gone', () => {
    const box = sandbox()
    try {
      for (const extra of [
        ['--target', 'claude'],
        ['--skills', 'task'],
        ['--project', box.project]
      ]) {
        const run = cli(['uninstall', '--gone', ...extra], { env: box.env })
        assert.equal(run.code, 1)
        assert.match(run.stderr, /^agent-skills: uninstall --gone takes no --target, --skills or --project/)
      }
    } finally {
      box.cleanup()
    }
  })
})
