/*
 * Tests of the nightly report template (templates/nightly/nightly-report.mjs): checks from .skribly/nightly.json run
 * as argument arrays and report ok or FAIL with the first error line, profile commands with shell syntax are skipped
 * and named, a missing program and a timeout are reported, agent branches of the last day are counted, and the
 * script writes the Markdown report and exits 1 only with --strict.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { checksFor, duration, markdown, nightly, plainCommand } from '../templates/nightly/nightly-report.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'templates', 'nightly', 'nightly-report.mjs')
const write = (dir, rel, data) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), typeof data === 'string' ? data : JSON.stringify(data))
}
const git = (dir, ...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })

function repo(box) {
  const dir = path.join(box.dir, 'shop')
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', 'develop')
  git(dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'chore: start')
  return dir
}

describe('nightly report', () => {
  it('runs the checks, reports the first error line and counts agent branches', () => {
    const box = sandbox()
    try {
      const dir = repo(box)
      write(dir, '.skribly/nightly.json', {
        checks: [
          { name: 'test', run: [process.execPath, '-e', 'console.log("12 passed")'] },
          {
            name: 'lint',
            run: [process.execPath, '-e', 'console.error("src/a.js:3 error no-unused-vars"); process.exit(2)']
          },
          { name: 'e2e', run: ['surely-not-a-program-here'] },
          { name: 'slow', run: [process.execPath, '-e', 'setTimeout(() => {}, 5000)'] }
        ]
      })
      git(dir, 'branch', 'agent/issue-7')
      const report = nightly({ dir, timeout: 1500 })
      const by = Object.fromEntries(report.items.map((i) => [i.name, i]))
      assert.equal(by.test.state, 'ok')
      assert.equal(by.lint.state, 'fail')
      assert.equal(by.lint.detail, 'src/a.js:3 error no-unused-vars')
      assert.equal(by.e2e.detail, 'surely-not-a-program-here not found')
      assert.match(by.slow.detail, /^timed out/)
      assert.equal(by['agent runs'].detail, '1 agent branch(es) updated, 0 report file(s)')
      assert.equal(report.failed, 3)
      const md = markdown(report)
      assert.match(md, /^# Nightly report: shop, \d{4}-\d{2}-\d{2}$/m)
      assert.match(md, /^\| lint \| FAIL \| \d+ s \| src\/a\.js:3 error no-unused-vars \|$/m)
    } finally {
      box.cleanup()
    }
  })

  it('takes plain profile commands and skips one with shell syntax', () => {
    const box = sandbox()
    try {
      const dir = repo(box)
      write(dir, '.skribly/project.json', { commands: { test: 'npm run test', lint: 'npm run lint && npm run css' } })
      assert.deepEqual(checksFor(dir), [
        { name: 'test', run: ['npm', 'run', 'test'] },
        { name: 'lint', skip: 'the command uses shell syntax; list it in .skribly/nightly.json' }
      ])
      assert.equal(plainCommand('pytest -q "tests dir"'), null)
      assert.equal(duration('15m', 1), 900_000)
      assert.equal(duration('24h', 1), 86_400_000)
      assert.equal(duration('soon', 7), 7)
    } finally {
      box.cleanup()
    }
  })

  it('writes the report file and exits 1 only with --strict', () => {
    const box = sandbox()
    try {
      const dir = repo(box)
      write(dir, '.skribly/nightly.json', {
        checks: [{ name: 'test', run: [process.execPath, '-e', 'process.exit(1)'] }]
      })
      const out = path.join(box.dir, 'night.md')
      const plain = spawnSync(process.execPath, [SCRIPT, '--dir', dir, '--out', out], { encoding: 'utf8' })
      assert.equal(plain.status, 0, plain.stderr)
      assert.ok(existsSync(out))
      assert.match(readFileSync(out, 'utf8'), /1 failing/)
      const strict = spawnSync(process.execPath, [SCRIPT, '--dir', dir, '--out', out, '--strict'], { encoding: 'utf8' })
      assert.equal(strict.status, 1)
    } finally {
      box.cleanup()
    }
  })
})
