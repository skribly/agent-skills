/*
 * Tests of the release skill script: the checklist is read live from section 9.3 of release-train.md and the
 * read-only repository checks fail on main, a dirty tree, a version mismatch, a missing changelog entry or a used tag.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { checks, readChecklist } from '../skills/release/scripts/release.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'release', 'scripts', 'release.mjs')
const TRAIN = [
  '## 9. Train',
  '',
  '### 9.3 Mechanics',
  '',
  '- **Changelogs.** One entry per release,',
  '  written by the train.',
  '- **Weekly routine (Monday).**',
  '  1. Check versions.',
  '  2. Merge security updates.',
  '',
  '### 9.4 Next',
  '',
  '- **Not this.** Other section.',
  ''
].join('\n')

function repo(
  box,
  { version = '0.3.0', pkg = version, changelog = '## [Unreleased]\n\n### Added\n\n- A thing.\n' } = {}
) {
  const g = (...a) => spawnSync('git', a, { cwd: box.project, encoding: 'utf8', env: box.env })
  g('init', '-q', '-b', 'main')
  writeFileSync(path.join(box.project, 'package.json'), JSON.stringify({ name: 'x', version: pkg }))
  writeFileSync(path.join(box.project, 'VERSION'), `${version}\n`)
  writeFileSync(path.join(box.project, 'CHANGELOG.md'), changelog)
  g('add', 'package.json', 'VERSION', 'CHANGELOG.md')
  g('commit', '-q', '-m', 'init')
  g('checkout', '-q', '-b', 'develop')
  return g
}
const failed = (rs) => rs.filter((r) => !r.ok).map((r) => r.name)

describe('release script', () => {
  it('reads section 9.3 only, with the weekly routine sub-steps', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'release-train.md'), TRAIN)
      const items = readChecklist(dir)
      assert.deepEqual(
        items.map((i) => i.title),
        ['Changelogs', 'Weekly routine (Monday)']
      )
      assert.deepEqual(items[1].steps, ['Check versions.', 'Merge security updates.'])
      const r = spawnSync(process.execPath, [SCRIPT, 'checklist'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.doesNotMatch(r.stdout, /Not this/)
      assert.match(r.stdout, /One entry per release, written by the train\./)
    } finally {
      box.cleanup()
    }
  })

  it('passes on a clean develop with a filled Unreleased entry', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.deepEqual(failed(checks(box.project, '0.3.0')), [])
    } finally {
      box.cleanup()
    }
  })

  it('fails on a version mismatch, a missing entry and a used tag', () => {
    const box = sandbox()
    try {
      const g = repo(box, { pkg: '0.2.12', changelog: '# Changelog\n' })
      assert.deepEqual(failed(checks(box.project, '0.3.0')), ['package.json and VERSION agree', 'changelog entry'])
      g('tag', 'v0.3.0')
      assert.ok(failed(checks(box.project, '0.3.0')).includes('tag is free'))
      assert.deepEqual(failed(checks(box.project, 'x')), ['version'])
    } finally {
      box.cleanup()
    }
  })

  it('fails on main and on a dirty tree', () => {
    const box = sandbox()
    try {
      const g = repo(box)
      writeFileSync(path.join(box.project, 'stray.txt'), 's')
      assert.deepEqual(failed(checks(box.project, '0.3.0')), ['clean tree'])
      g('checkout', '-q', 'main')
      assert.ok(failed(checks(box.project, '0.3.0')).includes('branch'))
    } finally {
      box.cleanup()
    }
  })
})
