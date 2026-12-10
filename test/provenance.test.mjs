/*
 * Tests the provenance of installed skills and `agent-skills audit`: the version comes from the skill's front matter,
 * the commit from the .git files of a checkout (a loose ref, packed-refs and a detached HEAD) without starting git, an
 * install records both, and the audit reports an untouched copy as ok, an edited one as modified, a removed one as
 * missing and a hand-made skill folder beside them as not recorded, exiting 1 only for modified or missing.
 */

import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { commitOf, versionOf } from '../cli/lib/provenance.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const SHA = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)

describe('provenance', () => {
  let box
  afterEach(() => box?.cleanup())

  it('reads the version of a skill', () => {
    assert.match(versionOf(path.join(REPO, 'skills', 'commit')), /^\d+\.\d+\.\d+/)
    box = sandbox()
    assert.equal(versionOf(box.project), null)
  })

  it('reads the commit from a loose ref, packed-refs and a detached HEAD', () => {
    box = sandbox()
    const git = path.join(box.project, '.git')
    mkdirSync(path.join(git, 'refs', 'heads'), { recursive: true })
    const skill = path.join(box.project, 'skills', 'x')
    mkdirSync(skill, { recursive: true })
    writeFileSync(path.join(git, 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(path.join(git, 'refs', 'heads', 'main'), `${SHA}\n`)
    assert.equal(commitOf(skill), SHA)
    rmSync(path.join(git, 'refs', 'heads', 'main'))
    writeFileSync(path.join(git, 'packed-refs'), `# pack-refs\n${OTHER} refs/heads/main\n`)
    assert.equal(commitOf(skill), OTHER)
    writeFileSync(path.join(git, 'HEAD'), `${SHA}\n`)
    assert.equal(commitOf(skill), SHA)
    writeFileSync(path.join(git, 'HEAD'), 'ref: refs/../../etc\n')
    assert.equal(commitOf(skill), null)
  })
})

describe('agent-skills audit', () => {
  let box
  afterEach(() => box?.cleanup())

  it('reports ok, modified, missing and not recorded, and exits 1 only for the first two', () => {
    box = sandbox()
    const install = cli(
      [
        'install',
        '--target',
        'claude',
        '--scope',
        'project',
        '--project',
        box.project,
        '--skills',
        'commit,review',
        '--mode',
        'copy'
      ],
      { env: box.env }
    )
    assert.equal(install.code, 0, install.out)
    const record = JSON.parse(readFileSync(path.join(box.home, '.config', 'agent-skills', 'installs.json'), 'utf8'))
    const entry = record.entries.find((e) => e.skill === 'commit' && e.kind === 'dir')
    assert.match(entry.version, /^\d+\.\d+\.\d+/)
    assert.ok('commit' in entry)

    const clean = cli(['audit', '--json'], { env: box.env })
    assert.equal(clean.code, 0, clean.out)
    assert.equal(JSON.parse(clean.stdout).problems, 0)

    const skills = path.join(box.project, '.claude', 'skills')
    writeFileSync(path.join(skills, 'commit', 'SKILL.md'), 'edited\n')
    rmSync(path.join(skills, 'review'), { recursive: true })
    cpSync(path.join(REPO, 'skills', 'plan'), path.join(skills, 'hand-made'), { recursive: true })
    const after = cli(['audit', '--json'], { env: box.env })
    assert.equal(after.code, 1)
    const report = JSON.parse(after.stdout)
    const state = (name) => report.items.find((i) => i.skill === name)?.state
    assert.equal(state('commit'), 'modified')
    assert.equal(state('review'), 'missing')
    assert.equal(state('hand-made'), 'unknown')

    const pl = cli(['audit', '--lang', 'pl'], { env: box.env })
    assert.match(pl.stdout, /zmieniony od instalacji/)
  })
})
