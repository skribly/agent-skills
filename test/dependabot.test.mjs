/*
 * Tests of skills/deps-update/scripts/dependabot.mjs, the dependency-update preset of the repository standard: one
 * entry per ecosystem and folder (test fixtures left out), weekly on one day, minor and patch grouped, security
 * updates grouped apart, no comment in the YAML, a file of another author kept unless --force, and a second write that
 * changes nothing.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { ecosystems, render } from '../skills/deps-update/scripts/dependabot.mjs'
import { parseYaml } from '../shared/scripts/yaml-lite.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'deps-update', 'scripts', 'dependabot.mjs')
const write = (dir, rel, text = '{}') => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), text)
}

describe('deps-update: Dependabot preset', () => {
  it('lists every ecosystem and folder, and leaves test fixtures out', () => {
    const box = sandbox()
    try {
      const dir = box.dir
      for (const f of ['package.json', 'web/package.json', 'web/bun.lock', 'api/pyproject.toml', 'api/uv.lock'])
        write(dir, f)
      for (const f of ['composer.json', 'Dockerfile', 'compose.yaml', 'infra/main.tf', '.github/workflows/ci.yml'])
        write(dir, f, 'x')
      write(dir, 'test/fixtures/app/package.json')
      assert.deepEqual(
        ecosystems(dir).map((e) => `${e.ecosystem} ${e.directory}`),
        [
          'bun /web',
          'composer /',
          'docker /',
          'docker-compose /',
          'github-actions /',
          'npm /',
          'terraform /infra',
          'uv /api'
        ]
      )
    } finally {
      box.cleanup()
    }
  })

  it('renders weekly updates with minor and patch grouped and security apart, without comments', () => {
    const text = render([{ ecosystem: 'npm', directory: '/' }], { day: 'tuesday', time: '06:30' })
    assert.equal(/#/.test(text), false)
    const y = parseYaml(text)
    assert.equal(y.version, 2)
    const [u] = y.updates
    assert.equal(u['package-ecosystem'], 'npm')
    assert.deepEqual(u.schedule, { interval: 'weekly', day: 'tuesday', time: '06:30', timezone: 'Europe/Warsaw' })
    assert.equal(u.groups.security['applies-to'], 'security-updates')
    assert.deepEqual(u.groups['minor-and-patch']['update-types'], ['minor', 'patch'])
    assert.throws(() => render([], { day: 'someday' }), /--day/)
    assert.throws(() => render([], { time: '25:00' }), /--time/)
  })

  it('writes the file once, keeps a different one unless --force', () => {
    const box = sandbox()
    try {
      write(box.dir, 'package.json')
      const run = (...args) => spawnSync(process.execPath, [SCRIPT, box.dir, ...args], { encoding: 'utf8' })
      const first = run('--write')
      assert.equal(first.status, 0, first.stderr)
      assert.match(first.stdout, /^wrote \.github\/dependabot\.yml: npm \/$/m)
      assert.match(run('--write').stdout, /is up to date/)
      const file = path.join(box.dir, '.github', 'dependabot.yml')
      writeFileSync(file, 'version: 2\nupdates: []\n')
      const kept = run('--write', '--day', 'friday')
      assert.equal(kept.status, 1)
      assert.equal(readFileSync(file, 'utf8'), 'version: 2\nupdates: []\n')
      assert.equal(run('--write', '--day', 'friday', '--force').status, 0)
      assert.match(readFileSync(file, 'utf8'), /day: "friday"/)
    } finally {
      box.cleanup()
    }
  })
})
