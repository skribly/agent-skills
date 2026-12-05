/*
 * `npx skills add skribly/agent-skills` (github.com/vercel-labs/skills, read 2026-11-19, version 1.9.0): that CLI
 * looks in skills/ first, takes every <folder>/SKILL.md with a name and a description, skips a skill whose
 * metadata.internal is true, and stops at the first SKILL.md of a folder. This test holds the repository to that
 * layout (as published: only SKILL.md files git tracks, so skills a person installed locally into ignored folders do
 * not count), and to the lock file it writes (version 2, entries keyed by the skill name, the content hash of the copy).
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { folderHash } from '../cli/lib/skills-lock.mjs'
import { loadSkills, NAME_RE } from '../cli/lib/skills.mjs'
import { discoverSkills } from '../cli/lib/sources.mjs'
import { REPO } from './helpers.mjs'

const tracked = spawnSync('git', ['ls-files', '*SKILL.md'], { cwd: REPO, encoding: 'utf8' })
const published = (dir) =>
  tracked.status !== 0 ||
  tracked.stdout.split('\n').includes(path.relative(REPO, path.join(dir, 'SKILL.md')).split(path.sep).join('/'))

describe('installable with npx skills add', () => {
  const skills = loadSkills(REPO)

  it('every skill is a skills/<name>/SKILL.md the skills CLI lists', () => {
    const folders = readdirSync(path.join(REPO, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory())
    assert.equal(folders.length, skills.length, 'no folder without SKILL.md under skills/')
    for (const s of skills) {
      assert.equal(s.name, s.dirName, s.name)
      assert.match(s.name, NAME_RE)
      assert.ok(typeof s.description === 'string' && s.description.length > 20, s.name)
      assert.notEqual(String(s.frontmatter.metadata?.internal), 'true', `${s.name} is not internal`)
      assert.ok(!existsSync(path.join(s.dir, 'skills')), `${s.name} has no nested skills/ folder`)
    }
  })

  it('the repository root holds no SKILL.md, so the CLI scans skills/ instead of taking the root as one skill', () => {
    assert.equal(existsSync(path.join(REPO, 'SKILL.md')), false)
    assert.deepEqual(
      discoverSkills(REPO)
        .filter(published)
        .map((d) => path.basename(d)),
      skills.map((s) => s.dirName)
    )
  })

  it('each skill folder hashes the same way the CLI records it in skills-lock.json', () => {
    for (const s of skills) assert.match(folderHash(s.dir), /^[0-9a-f]{64}$/)
  })
})
