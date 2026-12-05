/*
 * The shared npm scripts of the ecosystem standard exist in package.json (`setup`, `typecheck`, `lint`, `test`,
 * `test:e2e`, `format`, `format:check`, `check`), `check` runs the typecheck, the lint, the rules check and the drift check, and `.tools/check-syntax.mjs`
 * passes on this tree and fails on a file that does not parse.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO, sandbox } from './helpers.mjs'

const scripts = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).scripts

describe('the shared npm scripts', () => {
  it('are all there, and check runs the typecheck and the lint', () => {
    for (const name of ['setup', 'typecheck', 'lint', 'test', 'test:e2e', 'format', 'format:check', 'check']) {
      assert.equal(typeof scripts[name], 'string', name)
    }
    assert.match(scripts.check, /npm run typecheck && npm run lint/)
    assert.match(scripts['check:rules'], /agent-skills\.mjs rules --check --project \./)
    assert.match(scripts.check, /&& npm run check:rules/)
    assert.match(scripts['check:drift'], /agent-skills\.mjs drift --project \./)
    assert.match(scripts.check, /&& npm run check:drift/)
  })

  it('check-syntax passes on the tree and names a file that does not parse', () => {
    const tool = path.join(REPO, '.tools', 'check-syntax.mjs')
    const ok = spawnSync(process.execPath, [tool], { encoding: 'utf8' })
    assert.equal(ok.status, 0, ok.stderr)
    const box = sandbox()
    try {
      const copy = path.join(box.dir, '.tools')
      cpSync(tool, path.join(copy, 'check-syntax.mjs'))
      writeFileSync(path.join(box.dir, 'broken.mjs'), 'const = 1\n')
      const bad = spawnSync(process.execPath, [path.join(copy, 'check-syntax.mjs')], { encoding: 'utf8', env: box.env })
      assert.equal(bad.status, 1)
      assert.match(bad.stderr, /broken\.mjs/)
    } finally {
      box.cleanup()
    }
  })
})
