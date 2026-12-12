/*
 * Tests `tasks detect` of the task skill: the text lines for writing .tasks/workflow.md and the same facts as one
 * JSON object with --json, built by detectFacts, without author e-mail addresses.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { formatFacts } from '../skills/task/scripts/lib/detect.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const TASKS = path.join(REPO, 'skills', 'task', 'scripts', 'tasks.mjs')

function repo() {
  const box = sandbox()
  initRepo(box.project, box.env)
  writeFileSync(
    path.join(box.project, 'package.json'),
    JSON.stringify({ scripts: { test: 'node --test', build: 'tsc', postinstall: 'x' }, engines: { node: '>=22' } })
  )
  writeFileSync(path.join(box.project, 'pnpm-lock.yaml'), '')
  writeFileSync(path.join(box.project, 'AGENTS.md'), '# Rules\n\nOne.\n')
  git(['add', '.'], { cwd: box.project, env: box.env })
  git(['commit', '-q', '-m', 'feat: first'], { cwd: box.project, env: box.env })
  git(['switch', '-q', '-c', 'feature/one'], { cwd: box.project, env: box.env })
  git(['commit', '-q', '--allow-empty', '-m', 'fix: second'], { cwd: box.project, env: box.env })
  return box
}

const run = (box, ...args) =>
  spawnSync(process.execPath, [TASKS, 'detect', ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })

describe('tasks detect', () => {
  it('prints the facts as one JSON object with --json', () => {
    const box = repo()
    try {
      const out = run(box, '--json')
      assert.equal(out.status, 0, out.stderr)
      const facts = JSON.parse(out.stdout)
      assert.equal(facts.version, 1)
      assert.equal(facts.branch, 'feature/one')
      assert.equal(facts.origin, null)
      assert.equal(facts.trackerGuess, null)
      assert.deepEqual(facts.baseCandidates, ['main'])
      assert.deepEqual(facts.recentBranches, [{ name: 'feature/one', base: 'main' }])
      assert.deepEqual(facts.forkedFrom, { main: 1 })
      assert.deepEqual(
        facts.commits.map((c) => [c.subject, c.mine]),
        [
          ['fix: second', true],
          ['feat: first', true]
        ]
      )
      assert.deepEqual(facts.package, {
        scripts: { test: 'node --test', build: 'tsc', postinstall: 'x' },
        manager: 'pnpm',
        node: '>=22'
      })
      assert.equal(facts.makeTargets, null)
      assert.deepEqual(facts.agentGuides, [{ file: 'AGENTS.md', lines: 4 }])
      assert.ok(!out.stdout.includes('@example.test'))
    } finally {
      box.cleanup()
    }
  })

  it('keeps the text lines, formatted from the same facts', () => {
    const box = repo()
    try {
      const text = run(box)
      const facts = JSON.parse(run(box, '--json').stdout)
      assert.equal(text.status, 0, text.stderr)
      assert.equal(text.stdout.trimEnd(), formatFacts(facts))
      assert.match(text.stdout, /^branch: feature\/one · origin: - · tracker guess: -$/m)
      assert.match(text.stdout, /^recent branches: feature\/one <- main$/m)
      assert.match(text.stdout, /^ {2}\* [0-9a-f]+ fix: second$/m)
      assert.match(text.stdout, /^package scripts: test \(node --test\) · build \(tsc\)$/m)
      assert.match(text.stdout, /^package manager: pnpm · node >=22$/m)
    } finally {
      box.cleanup()
    }
  })

  it('names an unknown tracker host and asks', () => {
    const facts = {
      branch: 'main',
      origin: { host: 'git.example.org', path: 'team/app' },
      trackerGuess: 'unknown',
      defaultBranch: null,
      baseCandidates: [],
      recentBranches: [],
      forkedFrom: {},
      commits: [],
      package: null,
      composerScripts: ['test'],
      makeTargets: [],
      urls: [{ key: 'APP_URL', value: 'https://app.example.org', file: '.env.example' }],
      agentGuides: []
    }
    assert.equal(
      formatFacts(facts),
      [
        'branch: main · origin: git.example.org/team/app · tracker guess: - (ask: redmine, jira, linear?)',
        'default branch: - · base candidates: -',
        'composer scripts: test',
        'make targets: ',
        'urls: APP_URL=https://app.example.org (.env.example)'
      ].join('\n')
    )
  })
})
