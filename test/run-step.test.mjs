/*
 * Tests of the run-step skill script: the protocol is read live from section 23.3 of agents.md, tasks and the next
 * open task come from the step file, branch names are validated and the guard refuses main and dirty trees.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  branchName,
  finishCommands,
  nextTask,
  parseTasks,
  readProtocol,
  readRule,
  scratchFiles,
  staleLists,
  tidy
} from '../skills/run-step/scripts/run-step.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'run-step', 'scripts', 'run-step.mjs')
const run = (cwd, env, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env })
const sh = (cwd, env, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env })

const AGENTS = [
  '# Agents',
  '',
  '### 23.3 The step protocol',
  '',
  '1. Read the step.',
  '2. One task at a time.',
  '',
  '### 23.4 Escalate',
  '',
  '1. Not this one.',
  ''
].join('\n')
const STEP = [
  '# F15: Demo',
  '',
  '## Tasks',
  '',
  '- [x] F15-T01 [build] **Done.**',
  '  Check: ok',
  '- [ ] F15-T02 [mech] **Open.**',
  '  Check: ok',
  '- [ ] F15-T03 [review] **Later.**',
  ''
].join('\n')

describe('run-step script', () => {
  it('reads section 23.3 only, up to the next heading', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'agents.md'), AGENTS)
      assert.deepEqual(readProtocol(dir), ['1. Read the step.', '2. One task at a time.'])
      const r = run(box.project, box.env, 'protocol')
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /One task at a time/)
      assert.doesNotMatch(r.stdout, /Not this one/)
    } finally {
      box.cleanup()
    }
  })

  it('lists tasks and names the first open one', () => {
    assert.equal(parseTasks(STEP).length, 3)
    assert.equal(nextTask(STEP).id, 'F15-T02')
    assert.equal(nextTask(STEP.replaceAll('[ ]', '[x]')), null)
  })

  it('builds short lowercase branch names and refuses a bad type or a long slug', () => {
    assert.equal(branchName('feat', 'Run Step!'), 'feat/run-step')
    assert.throws(() => branchName('feature', 'x'), /type must be one of/)
    assert.throws(() => branchName('feat', 'a'.repeat(41)), /short/)
    assert.deepEqual(finishCommands('feat', 'run-step'), [
      'git checkout develop',
      'git merge --no-ff feat/run-step -m "merge: run step into develop"',
      'git push origin develop',
      'git branch -d feat/run-step'
    ])
  })

  it('guard refuses main and a dirty tree, and passes on a clean develop', () => {
    const box = sandbox()
    try {
      const g = (...a) => sh(box.project, box.env, ...a)
      g('init', '-q', '-b', 'main')
      writeFileSync(path.join(box.project, 'a.txt'), 'a')
      g('add', 'a.txt')
      g('commit', '-q', '-m', 'init')
      assert.equal(run(box.project, box.env, 'guard').status, 1, 'main refused')
      g('checkout', '-q', '-b', 'develop')
      assert.equal(run(box.project, box.env, 'guard').status, 0)
      writeFileSync(path.join(box.project, 'b.txt'), 'b')
      assert.equal(run(box.project, box.env, 'guard').status, 1, 'dirty tree refused')
    } finally {
      box.cleanup()
    }
  })

  it('reads the finished-work rule live from rules.md and never prints the neighbours', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      const rules = [
        '- **Other.** Not this.',
        '- **Finished work leaves the TODO (owner).** It leaves the TODO',
        '  the same day.',
        '- **Next.** Not this either.',
        ''
      ].join('\r\n')
      writeFileSync(path.join(dir, 'rules.md'), rules)
      assert.match(readRule(dir), /the same day/)
      assert.doesNotMatch(readRule(dir), /Not this/)
      assert.equal(readRule(dir, 'Missing rule'), null)
    } finally {
      box.cleanup()
    }
  })

  it('finds lists, plans and roadmaps outside the archive by name token, and keeps the allowed places', () => {
    const files = [
      'TODO.md',
      'docs/ROADMAP.md',
      'notes/plan.txt',
      'PLAN',
      '.docs/TODO.md',
      '.docs/plan/steps/F11.md',
      '.docs/archive/2026-11-11-TODO.md',
      '.docs/roadmap.md',
      '.docs/adr/0001-plan-format.md',
      'docs/explanation.md',
      'test/plan-step.test.mjs',
      'src/todoList.ts',
      'packages/a/.docs/TODO.md',
      'ROADMAP2026.md'
    ]
    assert.deepEqual(staleLists(files), [
      'TODO.md',
      'docs/ROADMAP.md',
      'notes/plan.txt',
      'PLAN',
      '.docs/roadmap.md',
      'ROADMAP2026.md'
    ])
  })

  it('finds scratch, backup and notes files by name and skips the archive', () => {
    const files = [
      'a.js.bak',
      'AGENTS.md.bak-agent-skills',
      'scratch.md',
      'notes.md',
      'src/draft-2.md',
      'x.orig',
      'src/a.ts~',
      'src/notes-parser.ts',
      'templates/a.md',
      '.docs/archive/notes.md',
      'README.md'
    ]
    assert.deepEqual(scratchFiles(files), [
      'a.js.bak',
      'AGENTS.md.bak-agent-skills',
      'scratch.md',
      'notes.md',
      'src/draft-2.md',
      'x.orig',
      'src/a.ts~'
    ])
  })

  it('tidy passes on a clean fixture repository and fails on each kind of leftover', () => {
    const box = sandbox()
    try {
      const g = (...a) => sh(box.project, box.env, ...a)
      const put = (f, body) => {
        mkdirSync(path.dirname(path.join(box.project, f)), { recursive: true })
        writeFileSync(path.join(box.project, f), body)
      }
      g('init', '-q', '-b', 'develop')
      put('README.md', 'x')
      put('.docs/TODO.md', 'generated')
      put('.docs/archive/DONE.md', 'done')
      g('add', 'README.md', '.docs/TODO.md', '.docs/archive/DONE.md')
      g('commit', '-q', '-m', 'init')
      let rs = tidy(box.project, '2026-11-11')
      assert.deepEqual(
        rs.filter((r) => r.status === 'FAIL'),
        []
      )
      assert.equal(rs.find((r) => r.status === 'manual').name, 'docs and CHANGELOG.md')
      put('ROADMAP.md', 'old')
      put('scratch.md', 'x')
      put('src/new.ts', 'x')
      rs = tidy(box.project, '2026-11-11')
      const fails = rs.filter((r) => r.status === 'FAIL')
      assert.equal(fails.length, 3)
      assert.match(
        fails.find((r) => r.name.startsWith('finished list')).detail,
        /git mv ROADMAP\.md \.docs\/archive\/2026-11-11-ROADMAP\.md/
      )
      assert.match(fails.find((r) => r.name.startsWith('scratch')).detail, /scratch\.md/)
      assert.match(fails.find((r) => r.name === 'untracked files').detail, /src\/new\.ts/)
      assert.doesNotMatch(fails.find((r) => r.name === 'untracked files').detail, /scratch|ROADMAP/)
    } finally {
      box.cleanup()
    }
  })

  it('tidy finds the plan from --repo when run from an unrelated folder', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        path.join(dir, 'rules.md'),
        '- **Finished work leaves the TODO (owner).** Move it to the archive.\n'
      )
      writeFileSync(path.join(dir, 'agents.md'), AGENTS)
      const elsewhere = path.join(box.home, 'elsewhere')
      mkdirSync(elsewhere, { recursive: true })
      const r = run(elsewhere, box.env, 'tidy', '--repo', box.project, '--date', '2026-11-11')
      assert.match(r.stdout, /Move it to the archive/)
      assert.doesNotMatch(r.stdout, /plan not found/)
    } finally {
      box.cleanup()
    }
  })

  it('the tidy command prints the live rule, lists leftovers with forward slashes and exits 1', () => {
    const box = sandbox()
    try {
      const g = (...a) => sh(box.project, box.env, ...a)
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        path.join(dir, 'rules.md'),
        '- **Finished work leaves the TODO (owner).** Move it to the archive.\n'
      )
      writeFileSync(path.join(dir, 'agents.md'), AGENTS)
      g('init', '-q', '-b', 'develop')
      g('add', '.docs/plan/rules.md', '.docs/plan/agents.md')
      g('commit', '-q', '-m', 'init')
      let r = run(box.project, box.env, 'tidy', '--date', '2026-11-11')
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.match(r.stdout, /Move it to the archive/)
      mkdirSync(path.join(box.project, 'docs'), { recursive: true })
      writeFileSync(path.join(box.project, 'docs', 'TODO.md'), 'hand-written')
      r = run(box.project, box.env, 'tidy', '--date', '2026-11-11')
      assert.equal(r.status, 1)
      assert.match(
        r.stdout,
        /FAIL\s+finished list outside the archive: docs\/TODO\.md: .*\.docs\/archive\/2026-11-11-TODO\.md/
      )
    } finally {
      box.cleanup()
    }
  })
})
