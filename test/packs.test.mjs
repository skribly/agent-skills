/*
 * Tests of the skill packs (cli/lib/packs.mjs, `agent-skills packs` and `install --pack`): the frontend pack names
 * dawidolko/frontend-skills, an unknown pack or a pack next to a source is refused, and an install by pack goes
 * through the clone, the scan and the install record of a third-party source. The clone is a fake git on PATH that
 * copies a local folder shaped like the pack (skills/<group>/<name>/SKILL.md), so no test uses the network.
 */

import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { formatPacks, PACKS, packSource } from '../cli/lib/packs.mjs'
import { cli, sandbox } from './helpers.mjs'

const skillMd = (name, what) =>
  `---\nname: ${name}\ndescription: ${what} Use for "${name}".\nlicense: MIT\n---\n\n# ${name}\n\nSteps.\n`

describe('skill packs', () => {
  it('names the frontend pack by its own repository and refuses unknown packs', () => {
    assert.equal(packSource('frontend'), 'dawidolko/frontend-skills')
    assert.equal(packSource('Frontend'), 'dawidolko/frontend-skills')
    assert.equal(PACKS.frontend.licence, 'MIT')
    assert.throws(() => packSource('backend'), /unknown pack "backend"; packs: frontend/)
    assert.match(formatPacks(), /^frontend {2}.+https:\/\/github\.com\/dawidolko\/frontend-skills, MIT\)$/m)
    const box = sandbox()
    try {
      const list = cli(['packs', '--json'], { env: box.env })
      assert.equal(list.code, 0, list.out)
      assert.equal(JSON.parse(list.stdout).frontend.repo, 'dawidolko/frontend-skills')
      const both = cli(['install', 'a/b', '--pack', 'frontend', '--target', 'claude'], { env: box.env })
      assert.notEqual(both.code, 0)
      assert.match(both.stderr, /a source or --pack, not both/)
      assert.match(cli(['install', '--pack', 'nope', '--target', 'claude'], { env: box.env }).stderr, /unknown pack/)
    } finally {
      box.cleanup()
    }
  })

  it('installs the pack like an owner/repo source: clone, scan and the origin in the record', (t) => {
    if (process.platform === 'win32') return t.skip('the fake git is a shell script')
    const box = sandbox()
    try {
      const pack = path.join(box.dir, 'pack')
      for (const [group, name] of [
        ['accessibility', 'fe-a11y-core'],
        ['performance', 'fe-images']
      ]) {
        mkdirSync(path.join(pack, 'skills', group, name), { recursive: true })
        writeFileSync(path.join(pack, 'skills', group, name, 'SKILL.md'), skillMd(name, `Front-end ${name} checks.`))
      }
      const bin = path.join(box.dir, 'bin')
      mkdirSync(bin)
      const calls = path.join(box.dir, 'git-calls.txt')
      writeFileSync(
        path.join(bin, 'git'),
        `#!/bin/sh\nif [ "$1" = config ]; then exit 1; fi\nfor a; do url=$last; last=$a; done\necho "$url" >> "${calls}"\ncp -R "${pack}" "$last"\n`
      )
      chmodSync(path.join(bin, 'git'), 0o755)
      const env = { ...box.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }
      const r = cli(['install', '--pack', 'frontend', '--target', 'claude', '--project', box.project, '--no-detect'], {
        env
      })
      assert.equal(r.code, 0, r.out)
      assert.equal(readFileSync(calls, 'utf8').trim(), 'https://github.com/dawidolko/frontend-skills.git')
      assert.match(r.stdout, /^scan: 2 skill\(s\), 0 error\(s\), 0 warning\(s\)$/m)
      for (const name of ['fe-a11y-core', 'fe-images'])
        assert.ok(existsSync(path.join(box.project, '.claude/skills', name, 'SKILL.md')), name)
      const record = JSON.parse(readFileSync(path.join(box.home, '.config/agent-skills/installs.json'), 'utf8'))
      const entry = record.entries.find((e) => e.skill === 'fe-images')
      assert.deepEqual(entry.origin, { source: 'dawidolko/frontend-skills', sourceType: 'github' })
    } finally {
      box.cleanup()
    }
  })
})
