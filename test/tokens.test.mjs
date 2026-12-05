/*
 * Tests of the cheap-and-pleasant gates: the token report covers every skill and each run stays within its budget,
 * manifest --check fails when a planted skill grows past its budget and --rebudget resets it, manifest --write
 * --dry-run writes nothing, doctor names each problem with its fix, errors print one line unless DEBUG=1, and the
 * tracker client's notes --init has a dry run.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { budgetFor, estimateTokens } from '../cli/lib/tokens.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))

const evalsFor = (name) =>
  JSON.stringify({
    skill_name: name,
    evals: [],
    trigger_queries: {
      should_trigger: ['one', 'two', 'three', 'four'].map((n) => `prompt ${n} for ${name}`),
      should_not_trigger: ['one', 'two', 'three', 'four'].map((n) => `unrelated prompt ${n}`)
    }
  })

describe('token report and budgets', () => {
  it('estimates characters / 4 and budgets today plus 15 percent, rounded up to 50', () => {
    assert.equal(estimateTokens('abcd'), 1)
    assert.equal(estimateTokens('abcde'), 2)
    assert.equal(budgetFor(1000), 1150)
    assert.equal(budgetFor(1001), 1200)
  })

  it('tokens --json has a row for every skill, each run within its budget', () => {
    const manifest = JSON.parse(readFileSync(path.join(REPO, 'skills.json'), 'utf8'))
    const r = cli(['tokens', '--json'])
    assert.equal(r.code, 0, r.out)
    const rows = JSON.parse(r.stdout)
    assert.deepEqual(
      rows.map((x) => x.name),
      manifest.skills.map((s) => s.name)
    )
    for (const x of rows) {
      assert.ok(x.listing > 0 && x.run >= x.skill, x.name)
      assert.ok(x.run <= x.budget, `${x.name} runs ${x.run} tokens, budget ${x.budget}`)
    }
    const doc = readFileSync(path.join(REPO, '.docs', 'reference', 'tokens.md'), 'utf8')
    for (const x of rows) assert.ok(doc.includes(`| [${x.name}](../../skills/${x.name}/SKILL.md) |`), x.name)
  })

  it('manifest --check fails when a skill grows past its budget; --rebudget resets it', () => {
    const box = sandbox()
    try {
      const repo = path.join(box.dir, 'repo')
      for (const part of ['cli', 'shared', 'templates', 'schema', 'package.json', 'skills/task', 'skills/commit'])
        cpSync(path.join(REPO, part), path.join(repo, part), { recursive: true })
      const dir = path.join(repo, 'skills', 'grow')
      mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'SKILL.md')
      writeFileSync(
        file,
        `---\nname: grow\ndescription: Plants a skill that grows past its token budget, for the token budget tests only. Use for tests.\nlicense: ${pkg.license}\ncompatibility: No scripts.\nmetadata:\n  title: Growing skill\n  category: meta\n  tags: test\n  version: ${pkg.version}\n---\n\n# Grow\n`
      )
      mkdirSync(path.join(dir, 'evals'))
      writeFileSync(path.join(dir, 'evals', 'evals.json'), evalsFor('grow'))
      const run = (...args) =>
        spawnSync(process.execPath, [path.join(repo, 'cli', 'agent-skills.mjs'), ...args], { encoding: 'utf8' })
      assert.equal(run('manifest', '--write').status, 0)
      assert.equal(run('manifest', '--check').status, 0)
      appendFileSync(file, `\n${'Every line costs tokens. '.repeat(40)}\n`)
      const over = run('manifest', '--check')
      assert.equal(over.status, 1)
      assert.match(
        over.stdout,
        /skills\/grow: SKILL\.md and its default references are about \d+ tokens, over the budget/
      )
      assert.equal(run('manifest', '--write').status, 1, 'a plain --write keeps the budget')
      assert.equal(run('manifest', '--write', '--rebudget', 'grow').status, 0)
      assert.equal(run('manifest', '--check').status, 0)
    } finally {
      box.cleanup()
    }
  })

  it('manifest --write --dry-run writes nothing', () => {
    const before = readFileSync(path.join(REPO, 'skills.json'), 'utf8')
    const r = cli(['manifest', '--write', '--dry-run'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.stdout, /Dry run: nothing was written\./)
    const pl = cli(['manifest', '--write', '--dry-run', '--lang', 'pl'])
    assert.match(pl.stdout, /Próba: niczego nie zapisano\./)
    assert.equal(readFileSync(path.join(REPO, 'skills.json'), 'utf8'), before)
  })
})

describe('pleasant for people', () => {
  it('doctor explains each problem with its fix', () => {
    const box = sandbox()
    try {
      assert.equal(
        cli(['install', '--target', 'claude', '--project', box.project, '--skills', 'commit', '--no-detect'], {
          env: box.env
        }).code,
        0
      )
      rmSync(path.join(box.project, '.claude', 'skills', 'commit'), { recursive: true })
      const json = cli(['doctor', '--json', '--project', box.project], { env: box.env })
      const report = JSON.parse(json.stdout)
      assert.equal(json.code, 1)
      assert.equal(report.issues.length, 1)
      assert.match(report.issues[0].problem, /1 installed skill folder\(s\) are gone from .* \(commit\), so claude/)
      assert.match(report.issues[0].fix, /^run agent-skills sync to put them back/)
      const text = cli(['doctor', '--project', box.project], { env: box.env }).stdout
      assert.match(text, /Problems\n {2}- 1 installed skill folder\(s\) are gone.*\n {4}Fix: run agent-skills sync/)
      rmSync(box.project, { recursive: true })
      const gone = JSON.parse(cli(['doctor', '--json'], { env: box.env }).stdout)
      assert.match(gone.issues[0].problem, /no longer exists/)
      assert.match(gone.issues[0].fix, /uninstall --target all --project/)
    } finally {
      box.cleanup()
    }
  })

  it('errors print one line, and DEBUG=1 adds the stack trace', () => {
    const box = sandbox()
    try {
      const plain = cli(['install', '--target', 'vim'], { env: box.env })
      assert.equal(plain.code, 1)
      assert.equal(plain.stderr.trim().split('\n').length, 1)
      assert.match(plain.stderr, /^agent-skills: unknown target vim/)
      const debug = cli(['install', '--target', 'vim'], { env: { ...box.env, DEBUG: '1' } })
      assert.match(debug.stderr, /\n\s+at /)
    } finally {
      box.cleanup()
    }
  })

  it('tasks notes --init --dry-run writes nothing', () => {
    const box = sandbox()
    try {
      const r = cli(['tasks', 'notes', '42', '--init', '--dry-run'], { env: box.env, cwd: box.project })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /Dry run: would write .*NOTES\.md/)
      assert.ok(!existsSync(path.join(box.project, '.tasks')))
    } finally {
      box.cleanup()
    }
  })
})
