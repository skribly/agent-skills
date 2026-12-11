/*
 * Tests the provenance of installed skills and `agent-skills audit`: the version comes from the skill's front matter,
 * the commit from the .git files of a checkout (a loose ref, packed-refs and a detached HEAD) without starting git, an
 * install records both, and the audit reports an untouched copy as ok, an edited one as modified, a removed one as
 * missing and a hand-made skill folder beside them as not recorded, exiting 1 only for modified or missing.
 * It also covers the tag, origin URL (credentials removed) and tree hash an install records, and `audit <path|repo>`,
 * which compares the installed set with a reference folder or clone: a changed file shows as modified with both hashes.
 */

import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { hashPath } from '../cli/lib/installer.mjs'
import { commitOf, provenanceOf, tagOf, versionOf } from '../cli/lib/provenance.mjs'
import { cli, git, initRepo, REPO, sandbox } from './helpers.mjs'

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

describe('provenance of an install', () => {
  let box
  afterEach(() => box?.cleanup())

  it('reads the tag of the commit and the origin URL without credentials', () => {
    box = sandbox()
    const git = path.join(box.project, '.git')
    mkdirSync(path.join(git, 'refs', 'tags', 'release'), { recursive: true })
    const skill = path.join(box.project, 'skills', 'x')
    mkdirSync(skill, { recursive: true })
    writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: x\ndescription: x\n---\n')
    writeFileSync(path.join(git, 'HEAD'), `${SHA}\n`)
    writeFileSync(path.join(git, 'refs', 'tags', 'release', 'v1.0.0'), `${SHA}\n`)
    writeFileSync(
      path.join(git, 'config'),
      '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://user:secret@example.test/team/skills.git\n'
    )
    const prov = provenanceOf(skill)
    assert.equal(prov.commit, SHA)
    assert.equal(prov.tag, 'release/v1.0.0')
    assert.equal(prov.repository, 'https://example.test/team/skills.git')
    assert.match(prov.tree, /^sha256:[0-9a-f]{64}$/)
    rmSync(path.join(git, 'refs', 'tags'), { recursive: true })
    writeFileSync(path.join(git, 'packed-refs'), `${OTHER} refs/tags/v2.0.0\n^${SHA}\n`)
    assert.equal(tagOf(skill), 'v2.0.0')
    writeFileSync(path.join(git, 'packed-refs'), `${OTHER} refs/tags/v3.0.0\n`)
    assert.equal(tagOf(skill), null)
  })

  it('records the tree hash of each installed skill', () => {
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
        'commit',
        '--mode',
        'copy'
      ],
      { env: box.env }
    )
    assert.equal(install.code, 0, install.out)
    const record = JSON.parse(readFileSync(path.join(box.home, '.config', 'agent-skills', 'installs.json'), 'utf8'))
    const entry = record.entries.find((e) => e.skill === 'commit' && e.kind === 'dir')
    assert.equal(entry.tree, hashPath(path.join(REPO, 'skills', 'commit')))
    assert.ok('tag' in entry && 'repository' in entry)
  })
})

describe('agent-skills audit <path|repo>', () => {
  let box
  afterEach(() => box?.cleanup())

  it('lists same, modified with both hashes, added and missing against a cloned repository', () => {
    box = sandbox()
    const reference = path.join(box.dir, 'reference')
    for (const name of ['commit', 'review', 'plan'])
      cpSync(path.join(REPO, 'skills', name), path.join(reference, 'skills', name), { recursive: true })
    initRepo(reference, box.env)
    git(['add', '-A'], { cwd: reference, env: box.env })
    git(['commit', '-q', '-m', 'skills'], { cwd: reference, env: box.env })
    const head = git(['rev-parse', 'HEAD'], { cwd: reference, env: box.env })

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
        'commit,review,spec',
        '--mode',
        'copy'
      ],
      { env: box.env }
    )
    assert.equal(install.code, 0, install.out)
    const edited = path.join(box.project, '.claude', 'skills', 'review', 'SKILL.md')
    writeFileSync(edited, `${readFileSync(edited, 'utf8')}\nOne more line.\n`)

    const run = cli(['audit', reference, '--project', box.project, '--json'], { env: box.env })
    assert.equal(run.code, 1, run.out)
    const report = JSON.parse(run.stdout)
    assert.equal(report.commit, head)
    const item = (name) => report.items.find((i) => i.skill === name)
    assert.equal(item('commit').state, 'same')
    assert.equal(item('spec').state, 'added')
    assert.equal(item('plan').state, 'missing')
    const review = item('review')
    assert.equal(review.state, 'modified')
    assert.deepEqual(review.files, ['SKILL.md'])
    assert.match(review.installed, /^sha256:/)
    assert.match(review.reference, /^sha256:/)
    assert.notEqual(review.installed, review.reference)
    assert.equal(review.reference, hashPath(path.join(reference, 'skills', 'review')))
    assert.deepEqual([report.same, report.modified, report.added, report.missing], [1, 1, 1, 1])

    const text = cli(['audit', reference, '--project', box.project], { env: box.env })
    assert.match(text.stdout, /! review modified/)
    assert.match(text.stdout, /installed [0-9a-f]{12} · reference [0-9a-f]{12}/)
    const pl = cli(['audit', reference, '--project', box.project, '--lang', 'pl'], { env: box.env })
    assert.match(pl.stdout, /zmieniony/)
  })

  it('exits 0 when the installed set equals the reference', () => {
    box = sandbox()
    const reference = path.join(box.dir, 'reference')
    cpSync(path.join(REPO, 'skills', 'commit'), path.join(reference, 'commit'), { recursive: true })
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
        'commit',
        '--mode',
        'copy'
      ],
      { env: box.env }
    )
    assert.equal(install.code, 0, install.out)
    const run = cli(['audit', reference, '--project', box.project, '--json'], { env: box.env })
    assert.equal(run.code, 0, run.out)
    assert.equal(JSON.parse(run.stdout).same, 1)
  })
})
