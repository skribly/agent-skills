/*
 * Tests of the spec skill's script with a very long slug: new, check and status refuse a slug longer than 80
 * characters with a short message, instead of failing with ENAMETOOLONG from the file system, and a slug of 80
 * characters still works.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it } from 'node:test'
import { newSpec } from '../skills/spec/scripts/spec.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'spec', 'scripts', 'spec.mjs')
const run = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, ...args, '--project', dir], { encoding: 'utf8' })

describe('spec slugs that are too long', () => {
  it('are refused by new with a short message', () => {
    const box = sandbox()
    assert.throws(() => newSpec(box.project, 'a'.repeat(300)), /slug is longer than 80 characters/)
  })

  it('are refused by check and status without a file system error', () => {
    const box = sandbox()
    newSpec(box.project, 'cart-discounts')
    for (const args of [
      ['check', 'a'.repeat(300)],
      ['status', 'a'.repeat(300), 'done']
    ]) {
      const result = run(box.project, ...args)
      assert.equal(result.status, 1)
      assert.ok(!result.stderr.includes('ENAMETOOLONG'), result.stderr.slice(0, 200))
    }
  })

  it('still accept a slug of 80 characters', () => {
    const box = sandbox()
    const slug = 'b'.repeat(80)
    assert.ok(newSpec(box.project, slug).endsWith(`SPEC-${slug}.md`))
  })
})
