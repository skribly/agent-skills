/*
 * Tests of `agent-skills init` on the three fixture projects of test/fixtures/projects (a Node API, a Laravel-style
 * PHP app, a Python data project): the stack is detected, only the fitting skills are installed for the chosen agents,
 * a second run changes no file, a dry run writes nothing, hand-set profile values are kept, and `project disable` and
 * `project enable` switch one skill and keep init from adding a disabled one back (and answer in JSON with --json).
 * The skills written for the repositories of Skribly are installed only there.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, REPO, sandbox } from './helpers.mjs'

const FIXTURES = path.join(REPO, 'test', 'fixtures', 'projects')

function setUp(box, name) {
  const dir = path.join(box.dir, name)
  cpSync(path.join(FIXTURES, name), dir, { recursive: true })
  return dir
}

function snapshot(dir) {
  const out = {}
  const walk = (at) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, e.name)
      if (e.isDirectory()) walk(full)
      else out[path.relative(dir, full)] = `${statSync(full).mtimeMs}:${readFileSync(full, 'utf8').length}`
    }
  }
  walk(dir)
  return out
}

const skillsIn = (dir) => (existsSync(dir) ? readdirSync(dir).sort() : [])

const CASES = [
  {
    name: 'node-api',
    tags: ['backend', 'node'],
    has: ['api-tests', 'backend-tests', 'load-test', 'perf-backend', 'task', 'commit', 'train-skills'],
    lacks: ['wcag-audit', 'pagespeed', 'e2e-tests', 'db-migrations', 'docker', 'slice']
  },
  {
    name: 'laravel-app',
    tags: ['web', 'backend', 'database', 'php'],
    has: ['wcag-audit', 'db-migrations', 'api-tests', 'i18n', 'task', 'train-skills'],
    lacks: ['docker', 'seed', 'slice']
  },
  {
    name: 'python-data',
    tags: ['data', 'python'],
    has: ['task', 'commit', 'review', 'test-loop', 'train-skills'],
    lacks: ['api-tests', 'backend-tests', 'wcag-audit', 'db-migrations', 'docker', 'e2e-tests']
  }
]

describe('agent-skills init on fixture projects', () => {
  for (const c of CASES) {
    it(`${c.name}: detects the stack, installs the fitting skills only, and a second run changes nothing`, () => {
      const box = sandbox()
      try {
        const project = setUp(box, c.name)
        const first = cli(['init', '--project', project, '--agents', 'claude,codex', '--json'], { env: box.env })
        assert.equal(first.code, 0, first.out)
        const report = JSON.parse(first.stdout)
        assert.deepEqual(report.tags, c.tags)
        assert.deepEqual(report.targets, ['claude', 'codex'])
        const claude = skillsIn(path.join(project, '.claude', 'skills'))
        const shared = skillsIn(path.join(project, '.agents', 'skills'))
        assert.deepEqual(claude, [...report.skills].sort())
        assert.deepEqual(shared, claude, 'one copy per agent: Claude Code in .claude/skills, Codex in .agents/skills')
        for (const s of c.has) assert.ok(claude.includes(s), `${c.name} should get ${s}`)
        for (const s of c.lacks) assert.ok(!claude.includes(s), `${c.name} should not get ${s}`)
        assert.ok(existsSync(path.join(project, '.skribly', 'project.json')))
        assert.ok(existsSync(path.join(project, '.tasks', 'plans', 'README.md')))
        assert.ok(existsSync(path.join(project, '.tasks', 'specs', 'README.md')))

        const before = snapshot(project)
        const record = readFileSync(path.join(box.env.AGENT_SKILLS_CONFIG_DIR, 'installs.json'), 'utf8')
        const second = cli(['init', '--project', project, '--agents', 'claude,codex'], { env: box.env })
        assert.equal(second.code, 0, second.out)
        assert.match(second.stdout, /Nothing changed: the project was already set up\./)
        assert.deepEqual(snapshot(project), before)
        assert.equal(readFileSync(path.join(box.env.AGENT_SKILLS_CONFIG_DIR, 'installs.json'), 'utf8'), record)
      } finally {
        box.cleanup()
      }
    })
  }

  it('prints a short summary of what it found and installed', () => {
    const box = sandbox()
    try {
      const project = setUp(box, 'laravel-app')
      const r = cli(['init', '--project', project, '--agents', 'claude'], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /^Found: php, laravel · composer · stack tags web, backend, database, php$/m)
      assert.match(r.stdout, /^Commands: .*test `php artisan test`/m)
      assert.match(r.stdout, /^Skills: \d+ for this project, \d+ folder\(s\) added or updated$/m)
      assert.match(r.stdout, /^Left out \(\d+\): .*docker \(needs docker\)/m)
      assert.match(r.stdout, /^Undo: agent-skills uninstall --target all --project /m)
      assert.ok(r.stdout.split('\n').length < 25, 'the summary stays short')
    } finally {
      box.cleanup()
    }
  })

  it('writes nothing on --dry-run', () => {
    const box = sandbox()
    try {
      const project = setUp(box, 'node-api')
      const before = snapshot(project)
      const r = cli(['init', '--project', project, '--agents', 'claude', '--dry-run'], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /^Dry run: \d+ change\(s\) would be made, nothing was written\.$/m)
      assert.deepEqual(snapshot(project), before)
      assert.ok(!existsSync(path.join(box.env.AGENT_SKILLS_CONFIG_DIR, 'installs.json')))
    } finally {
      box.cleanup()
    }
  })

  it('keeps a value set by hand in .skribly/project.json', () => {
    const box = sandbox()
    try {
      const project = setUp(box, 'python-data')
      assert.equal(cli(['init', '--project', project, '--agents', 'codex'], { env: box.env }).code, 0)
      const file = path.join(project, '.skribly', 'project.json')
      const profile = JSON.parse(readFileSync(file, 'utf8'))
      profile.commands.test = 'pytest -q tests'
      writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`)
      const r = cli(['init', '--project', project, '--agents', 'codex'], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.equal(JSON.parse(readFileSync(file, 'utf8')).commands.test, 'pytest -q tests')
    } finally {
      box.cleanup()
    }
  })

  it('project disable removes a skill for every agent and init leaves it out; enable brings it back', () => {
    const box = sandbox()
    try {
      const project = setUp(box, 'laravel-app')
      assert.equal(cli(['init', '--project', project, '--agents', 'claude,codex'], { env: box.env }).code, 0)
      const dry = cli(['project', 'disable', 'wcag-audit', '--project', project, '--dry-run'], { env: box.env })
      assert.equal(dry.code, 0, dry.out)
      assert.ok(existsSync(path.join(project, '.claude', 'skills', 'wcag-audit')))
      const json = cli(['project', 'disable', 'wcag-audit', '--project', project, '--dry-run', '--json'], {
        env: box.env
      })
      assert.equal(json.code, 0, json.out)
      const answer = JSON.parse(json.stdout)
      assert.deepEqual(
        [answer.action, answer.skills, answer.dryRun, answer.disabled, answer.settingsChanged],
        ['disable', ['wcag-audit'], true, ['wcag-audit'], true]
      )
      assert.ok(answer.lines.some((l) => l.includes('wcag-audit')))
      assert.equal(cli(['project', 'disable', 'wcag-audit', '--project', project], { env: box.env }).code, 0)
      assert.ok(!existsSync(path.join(project, '.claude', 'skills', 'wcag-audit')))
      assert.ok(!existsSync(path.join(project, '.agents', 'skills', 'wcag-audit')))
      const again = cli(['init', '--project', project, '--agents', 'claude,codex'], { env: box.env })
      assert.match(again.stdout, /wcag-audit \(disabled\)/)
      assert.ok(!existsSync(path.join(project, '.claude', 'skills', 'wcag-audit')))
      assert.equal(cli(['project', 'enable', 'wcag-audit,docker', '--project', project], { env: box.env }).code, 0)
      assert.ok(existsSync(path.join(project, '.claude', 'skills', 'wcag-audit')))
      assert.ok(existsSync(path.join(project, '.agents', 'skills', 'docker')))
      const settings = JSON.parse(readFileSync(path.join(project, '.skribly', 'agent-skills.json'), 'utf8'))
      assert.deepEqual(settings, { version: 1, enabled: ['docker'], disabled: [] })
      const list = JSON.parse(cli(['project', 'list', '--project', project, '--json'], { env: box.env }).stdout)
      assert.deepEqual(
        list.rows.find((r) => r.name === 'docker'),
        { name: 'docker', stacks: ['docker'], fits: false, installed: true, state: 'enabled' }
      )
    } finally {
      box.cleanup()
    }
  })

  it('keeps the skills of Skribly out of other projects and says what the skill list costs', () => {
    const own = ['docs-sync', 'newsletter', 'plan-step', 'release', 'run-step', 'standard']
    const box = sandbox()
    try {
      const project = setUp(box, 'node-api')
      const run = () =>
        JSON.parse(
          cli(['init', '--project', project, '--agents', 'claude', '--dry-run', '--json'], { env: box.env }).stdout
        )
      const git = (...args) => assert.equal(spawnSync('git', args, { cwd: project, env: box.env }).status, 0)
      const other = run()
      assert.deepEqual(
        other.leftOut.filter((s) => own.includes(s.name)),
        own.map((name) => ({ name, why: 'needs skribly', needs: ['skribly'] }))
      )
      assert.ok(other.skills.includes('release-notes'))
      git('init', '-q')
      git('remote', 'add', 'origin', 'https://github.com/example/skribly.git')
      assert.equal(run().tags.includes('skribly'), false)
      git('remote', 'set-url', 'origin', 'git@github.com:skribly/example.git')
      const ours = run()
      assert.ok(ours.tags.includes('skribly'))
      assert.deepEqual(
        own.filter((name) => ours.skills.includes(name)),
        own
      )
      assert.ok(ours.listingTokens > other.listingTokens && other.listingTokens > 1000)
      const said = cli(['init', '--project', project, '--agents', 'claude', '--dry-run'], { env: box.env }).stdout
      assert.match(said, /^Skill list: about \d+00 tokens in every conversation/m)
    } finally {
      box.cleanup()
    }
  })

  it('refuses the home folder and a missing folder with a one-line error', () => {
    const box = sandbox()
    try {
      const home = cli(['init', '--project', box.home], { env: box.env })
      assert.equal(home.code, 1)
      assert.match(home.stderr, /^agent-skills: run this inside a project folder, not in your home folder/)
      const missing = cli(['init', '--project', path.join(box.dir, 'nope')], { env: box.env })
      assert.equal(missing.code, 1)
      assert.equal(missing.stderr.trim().split('\n').length, 1)
      assert.doesNotMatch(missing.stderr, /\n\s+at /)
    } finally {
      box.cleanup()
    }
  })
})
