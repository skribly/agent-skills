/*
 * Tests that the scripts with an entry check start when the checkout is reached through a symbolic link. They compared
 * `path.resolve(process.argv[1])` with the real path of the module, which differ for a link, so the script did nothing
 * and exited 0. Each script is run directly and through a link in a folder with a space; the output and the exit code
 * must be the same and not empty.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(path.join(tmpdir(), 'entry link '))
after(() => rmSync(scratch, { recursive: true, force: true }))

const link = path.join(scratch, 'checkout link')
symlinkSync(root, link, 'dir')
const cwd = path.join(scratch, 'work')
mkdirSync(cwd)

const scripts = [
  '.tools/validate-skills.mjs',
  'templates/nightly/nightly-report.mjs',
  'skills/project-docs/scripts/drift.mjs',
  'skills/project-docs/scripts/measure.mjs',
  'skills/project-docs/scripts/rules.mjs',
  'templates/ci/run-agent.mjs',
  'templates/ci/server/poll-issues.mjs'
]

const run = (file) => {
  const result = spawnSync(process.execPath, [file, '--help'], {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
    env: { PATH: process.env.PATH ?? '', HOME: scratch }
  })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

for (const script of scripts) {
  test(`${script} starts through a symbolic link`, () => {
    const direct = run(path.join(root, script))
    const linked = run(path.join(link, script))
    assert.ok(direct.out.trim(), 'the direct run prints something')
    assert.equal(linked.out, direct.out)
    assert.equal(linked.status, direct.status)
  })

  test(`${script} no longer compares the resolved argument with the module path`, () => {
    assert.doesNotMatch(readFileSync(path.join(root, script), 'utf8'), /path\.resolve\(process\.argv\[1\]\)\s*===/)
  })
}
