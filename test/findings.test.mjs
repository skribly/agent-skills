/*
 * This file tests the findings file of the review and audit skills.
 * The review lines and the audit table rows become findings of one fixed shape, worst first, with the verdict; a path
 * outside the project, an unknown severity and the table header are dropped; a secret is redacted; `write` puts the
 * file under .skribly/findings and `check` refuses a broken one; a linked .skribly, a linked findings folder and a
 * dangling link are refused, so nothing is written outside the project. The schema names the same fields.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { findingsFile, findingsProblems, parseReport, summary } from '../shared/scripts/findings.mjs'
import { REPO } from './helpers.mjs'

const REVIEW = `[med]  src/api/user.ts:31  no authorization check on PATCH  -> add requireOwner(req) like orders.ts:22
[high] src/cart.ts:88  total ignores discounts when qty is 0  -> reuse computeTotal(items)
[low]  src/cart.ts  console.log left in
[high] /etc/passwd:1  outside the project
[high] ../other/a.ts:1  outside too
[nit]  src/a.ts:1  not a severity
Verdict: fix high first`

const AUDIT = `| Sev | Where | Issue | Evidence | Fix |
|---|---|---|---|---|
| critical | config/app.php:12 | hard-coded API key | \`sk-abcdefghijklmnopqrstuvwx\` (40 chars) | move to env, rotate the key |`

const script = path.join(REPO, 'shared', 'scripts', 'findings.mjs')
const run = (args, input, cwd) => spawnSync(process.execPath, [script, ...args], { input, cwd, encoding: 'utf8' })

describe('findings file', () => {
  it('reads the review lines worst first, with fix and verdict', () => {
    const data = findingsFile({
      skill: 'review',
      base: 'develop',
      report: REVIEW,
      now: new Date('2026-11-20T10:00:00Z')
    })
    assert.deepEqual(findingsProblems(data), [])
    assert.equal(data.verdict, 'fix high first')
    assert.deepEqual(
      data.findings.map((f) => [f.severity, f.file, f.line]),
      [
        ['high', 'src/cart.ts', 88],
        ['medium', 'src/api/user.ts', 31],
        ['low', 'src/cart.ts', null]
      ]
    )
    assert.equal(data.findings[1].fix, 'add requireOwner(req) like orders.ts:22')
    assert.equal(data.findings[2].fix, null)
    assert.equal(summary(data), '3 finding(s) (1 high, 1 medium, 1 low); verdict: fix high first')
  })

  it('reads an audit table row and redacts a secret', () => {
    const { findings } = parseReport(AUDIT)
    assert.equal(findings.length, 1)
    assert.equal(findings[0].severity, 'critical')
    assert.equal(findings[0].file, 'config/app.php')
    assert.match(findings[0].message, /^hard-coded API key \(`\[redacted\]` \(40 chars\)\)$/)
    assert.equal(findings[0].fix, 'move to env, rotate the key')
  })

  it('refuses a broken file and a bad skill name', () => {
    assert.deepEqual(findingsProblems([]), ['not a JSON object'])
    const bad = {
      version: 2,
      skill: 'Review!',
      createdAt: 'x',
      base: null,
      verdict: null,
      findings: [{ severity: 'nit', file: '/a', line: 0, message: '', fix: 1 }]
    }
    assert.equal(findingsProblems(bad).length, 8)
    assert.throws(() => findingsFile({ skill: '../x', report: '' }), /--skill needs a skill name/)
  })

  it('writes and checks the file from the command line', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'findings-'))
    const written = run(['write', '--skill', 'review', '--base', 'develop'], REVIEW, dir)
    assert.equal(written.status, 0, written.stderr)
    assert.match(written.stdout, /^wrote \.skribly\/findings\/review\.json: 3 finding\(s\)/)
    const rel = '.skribly/findings/review.json'
    assert.equal(JSON.parse(readFileSync(path.join(dir, rel), 'utf8')).skill, 'review')
    assert.equal(run(['check', rel], '', dir).status, 0)
    writeFileSync(path.join(dir, 'bad.json'), '{"version":1}')
    const broken = run(['check', 'bad.json'], '', dir)
    assert.equal(broken.status, 1)
    assert.match(broken.stderr, /^bad\.json: skill must be a skill name/)
  })

  it('refuses a linked .skribly, a linked findings folder and a dangling link, and writes nothing outside', () => {
    const link = (target, at) => symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')
    const cases = [
      ['a linked .skribly', (dir, outside) => link(outside, path.join(dir, '.skribly')), '.skribly'],
      [
        'a linked findings folder',
        (dir, outside) => {
          mkdirSync(path.join(dir, '.skribly'))
          link(outside, path.join(dir, '.skribly', 'findings'))
        },
        '.skribly/findings'
      ],
      [
        'a dangling link',
        (dir, outside) => {
          mkdirSync(path.join(dir, '.skribly'))
          link(path.join(outside, 'missing'), path.join(dir, '.skribly', 'findings'))
        },
        '.skribly/findings'
      ]
    ]
    for (const [name, arrange, linked] of cases) {
      const dir = mkdtempSync(path.join(tmpdir(), 'findings-'))
      const outside = mkdtempSync(path.join(tmpdir(), 'findings-outside-'))
      arrange(dir, outside)
      const written = run(['write', '--skill', 'review'], REVIEW, dir)
      assert.equal(written.status, 1, name)
      assert.match(written.stderr, new RegExp(`^${linked.replace('.', '\\.')} is a symbolic link; refused`), name)
      assert.deepEqual(readdirSync(outside), [], name)
      assert.equal(existsSync(path.join(outside, 'missing')), false, name)
    }
  })

  it('replaces an existing file and leaves no temporary file', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'findings-'))
    assert.equal(run(['write', '--skill', 'review'], REVIEW, dir).status, 0)
    assert.equal(run(['write', '--skill', 'review'], '[low] a.ts:1  only one', dir).status, 0)
    const folder = path.join(dir, '.skribly', 'findings')
    assert.deepEqual(readdirSync(folder), ['review.json'])
    assert.equal(JSON.parse(readFileSync(path.join(folder, 'review.json'), 'utf8')).findings.length, 1)
  })

  it('matches the schema fields', () => {
    const schema = JSON.parse(readFileSync(path.join(REPO, 'schema', 'findings.schema.json'), 'utf8'))
    const data = findingsFile({ skill: 'review', report: REVIEW })
    assert.deepEqual(Object.keys(data).sort(), [...schema.required].sort())
    assert.deepEqual(Object.keys(data.findings[0]).sort(), [...schema.properties.findings.items.required].sort())
  })
})
