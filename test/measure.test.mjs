/*
 * Tests of the with-and-without measurement of the project-docs skill (scripts/measure.mjs, evals/measure.json):
 * the fixed tasks name existing fixtures and rule kinds of rules.mjs, the score prints per variant the passes and
 * the median tokens and seconds, compares each variant with "without", lists the missing runs, and a run of an
 * unknown task or variant or with a bad number is refused with its position. Nothing starts an agent.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { checkRuns, formatScore, loadTasks, score } from '../skills/project-docs/scripts/measure.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'project-docs', 'scripts', 'measure.mjs')
const spec = loadTasks()

const runsFor = (variant, tokens, seconds, pass) =>
  spec.tasks.map((t, i) => ({ task: t.id, variant, tokens: tokens + i, seconds, pass: pass(i) }))

describe('measure: the fixed tasks', () => {
  it('has five to ten tasks on existing fixtures, each with a prompt, a pass line and a rule kind', () => {
    assert.ok(spec.tasks.length >= 5 && spec.tasks.length <= 10, String(spec.tasks.length))
    assert.deepEqual(Object.keys(spec.variants), ['without', 'with', 'graph'])
    const ids = new Set()
    for (const t of spec.tasks) {
      assert.ok(!ids.has(t.id), t.id)
      ids.add(t.id)
      assert.ok(existsSync(path.join(REPO, 'test', 'fixtures', 'projects', t.fixture)), t.fixture)
      assert.ok(['command', 'naming', 'tests', 'generated', 'commits'].includes(t.rule), t.rule)
      assert.ok(t.prompt.length > 20 && t.pass.length > 20, t.id)
    }
  })
})

describe('measure: score', () => {
  it('prints passes and medians per variant and each variant against without', () => {
    const runs = [...runsFor('without', 1000, 100, (i) => i % 2 === 0), ...runsFor('with', 600, 70, () => true)]
    assert.deepEqual(checkRuns(runs, spec), [])
    const result = score(runs, spec)
    assert.deepEqual(
      result.rows.map((r) => [r.variant, r.runs, r.passed]),
      [
        ['without', 6, 3],
        ['with', 6, 6]
      ]
    )
    assert.equal(result.rows[0].tokens, 1002.5)
    assert.deepEqual(result.against, [{ variant: 'with', tokens: -40, seconds: -30, passRate: 50 }])
    assert.deepEqual(result.missing, [])
    const text = formatScore(result)
    assert.match(text, /^with against without: tokens -40%, time -30%, pass rate \+50% points$/m)
    assert.match(text, /^Every task has a with and a without run\.$/m)
  })

  it('lists the missing runs and says when there is nothing to compare against', () => {
    const result = score(runsFor('with', 500, 50, () => true).slice(0, 2), spec)
    assert.equal(result.missing.length, spec.tasks.length * 2 - 2)
    assert.match(formatScore(result), /^No "without" runs: nothing to compare against\.$/m)
    assert.match(formatScore(result), /^Missing runs \(\d+\): run-checks without, /m)
  })

  it('refuses unknown tasks and variants and bad numbers, with their position, from the command line', () => {
    const problems = checkRuns(
      [
        { task: 'nope', variant: 'with', tokens: 1, seconds: 1, pass: true },
        { task: 'run-checks', variant: 'maybe', tokens: -1, seconds: '3', pass: 'yes' }
      ],
      spec
    )
    assert.deepEqual(problems, [
      'run 1: unknown task "nope"',
      'run 2: unknown variant "maybe"',
      'run 2: tokens must be a number of zero or more',
      'run 2: seconds must be a number of zero or more',
      'run 2: pass must be true or false'
    ])
    const box = sandbox()
    try {
      const good = path.join(box.dir, 'good.json')
      const bad = path.join(box.dir, 'bad.json')
      writeFileSync(good, JSON.stringify(runsFor('without', 10, 1, () => true)))
      writeFileSync(bad, JSON.stringify([{ task: 'nope' }]))
      const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: box.env })
      const ok = run(['score', good, '--json'])
      assert.equal(ok.status, 0, ok.stderr)
      assert.equal(JSON.parse(ok.stdout).rows[0].passed, 6)
      const refused = run(['score', bad])
      assert.equal(refused.status, 1)
      assert.match(refused.stderr, /^measure: run 1: unknown task "nope"$/m)
      assert.equal(run(['score']).status, 2)
      assert.match(run(['tasks']).stdout, /^run-checks \(node-api, command\): /m)
    } finally {
      box.cleanup()
    }
  })
})
