/*
 * Tests the repro loop of the debug skill: a reproduction that fails until a fix lands, the comparison with the run
 * before, the confirmation a person gives (exit 3, then answer), the stored command reused, a program outside the
 * project refused, and watch mode rerunning after a file change.
 */

import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fingerprint } from '../skills/debug/scripts/repro-loop.mjs'
import { initRepo, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'debug', 'scripts', 'repro-loop.mjs')
const REPRO =
  "const fs = require('fs'); if (!fs.existsSync('fixed.txt')) { console.error('total is NaN at 12:04:31'); process.exit(1) } console.log('total 42')"

function project() {
  const box = sandbox()
  initRepo(box.project, box.env)
  writeFileSync(path.join(box.project, 'repro.cjs'), REPRO)
  return box
}

const loop = (box, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('repro-loop', () => {
  it('masks digits in the fingerprint', () => {
    assert.equal(fingerprint(1, 'failed at 12:04:31'), fingerprint(1, 'failed at 09:15:02'))
    assert.notEqual(fingerprint(1, 'a'), fingerprint(0, 'a'))
  })

  it('reruns the reproduction, compares runs and waits for the person when asked', () => {
    const box = project()
    try {
      const first = loop(box, 'run', '--confirm', 'Does the cart show 42?', '--', process.execPath, 'repro.cjs')
      assert.equal(first.code, 1, first.out)
      assert.match(first.out, /^run 1: reproduces \(exit 1\), first run/m)
      assert.match(first.out, /total is NaN/)
      const second = loop(box, 'run')
      assert.equal(second.code, 1)
      assert.match(second.out, /run 2: reproduces \(exit 1\), same output as run 1/)
      writeFileSync(path.join(box.project, 'fixed.txt'), 'x')
      const third = loop(box, 'run')
      assert.equal(third.code, 3, third.out)
      assert.match(third.out, /run 3: passes, changed since run 2/)
      assert.match(third.out, /CONFIRM: .*ask the person: "Does the cart show 42\?"/)
      const no = loop(box, 'answer', 'no', 'still', 'shows', 'NaN')
      assert.equal(no.code, 1)
      const yes = loop(box, 'answer', 'yes')
      assert.equal(yes.code, 0)
      const state = JSON.parse(readFileSync(path.join(box.project, '.tasks', 'repro', 'repro.json'), 'utf8'))
      assert.deepEqual(state.command, [process.execPath, 'repro.cjs'])
      assert.equal(state.runs.length, 3)
      assert.equal(state.runs[2].answer, 'yes')
      assert.match(loop(box, 'status').out, /run 3 .* passes [0-9a-f]{12} answer yes/)
      assert.match(readFileSync(path.join(box.project, '.git', 'info', 'exclude'), 'utf8'), /\/\.tasks\//)
      const plain = loop(box, 'run', '--name', 'plain', '--', process.execPath, 'repro.cjs')
      assert.equal(plain.code, 0)
    } finally {
      box.cleanup()
    }
  })

  it('refuses bad input', () => {
    const box = project()
    try {
      assert.equal(loop(box, 'run').code, 2)
      assert.equal(loop(box, 'run', '--name', '../x', '--', 'node').code, 2)
      assert.match(loop(box, 'run', '--', '../outside/tool').out, /outside the project/)
      assert.equal(loop(box, 'answer', 'yes').code, 2)
    } finally {
      box.cleanup()
    }
  })

  it('watch mode reruns after a file change', async () => {
    const box = project()
    try {
      const child = spawn(process.execPath, [SCRIPT, 'watch', '--max-runs', '2', '--', process.execPath, 'repro.cjs'], {
        cwd: box.project,
        env: box.env
      })
      let out = ''
      child.stdout.on('data', (d) => {
        out += d
      })
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error(`watch did not start: ${out}`)), 10_000)
        const tick = setInterval(() => {
          if (out.includes('watching')) {
            clearInterval(tick)
            clearTimeout(deadline)
            resolve()
          }
        }, 50)
      })
      await new Promise((r) => setTimeout(r, 300))
      writeFileSync(path.join(box.project, 'fixed.txt'), 'x')
      const code = await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => {
          child.kill()
          reject(new Error(`watch did not rerun: ${out}`))
        }, 15_000)
        child.on('exit', (c) => {
          clearTimeout(deadline)
          resolve(c)
        })
      })
      assert.equal(code, 0, out)
      assert.match(out, /run 2: passes/)
    } finally {
      box.cleanup()
    }
  })
})
