/*
 * Tests `agent-skills hooks install|uninstall|status --work-record` (CR-M0-7): the hook files belong to the repository,
 * the choice to the person. A second install changes nothing, `--paid off` stops it for one person only, uninstall
 * removes only this hook, and a linked worktree follows its main checkout.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { installPortableGuard } from '../cli/lib/agent-guard.mjs'
import { configDir, gitPlaces, paidIn } from '../shared/scripts/work-record.mjs'
import { cli, git, initRepo, sandbox } from './helpers.mjs'

const HOOK = '.agents/hooks/work-record.mjs'

function inside(work) {
  const box = sandbox()
  try {
    initRepo(box.project, box.env)
    const file = (name) => path.join(box.project, name)
    work({
      box,
      file,
      read: (name) => JSON.parse(readFileSync(file(name), 'utf8')),
      run: (action, ...more) =>
        cli(['hooks', action, '--work-record', '--project', box.project, ...more], { env: box.env }),
      paid: (dir = box.project) => paidIn(gitPlaces(dir), box.env)
    })
  } finally {
    box.cleanup()
  }
}

describe('hooks --work-record', () => {
  it('wires both agents in the background and writes the choice outside the repository', () =>
    inside(({ file, read, run, paid }) => {
      const first = run('install', '--paid', 'subscription')
      assert.equal(first.code, 0, first.stderr)
      assert.match(first.stdout, /copied \.agents\/hooks\/work-record\.mjs/)
      assert.match(first.stdout, /Never a prompt, an answer or a file/)
      assert.match(first.stdout, /no Skribly Tracker is set up for you/)
      const { hooks } = read('.claude/settings.json')
      assert.deepEqual(Object.keys(hooks), ['SessionStart', 'PostToolUse', 'PostToolUseFailure', 'Stop', 'SessionEnd'])
      assert.equal(hooks.PostToolUse[0].matcher, 'Bash')
      assert.equal(hooks.Stop[0].hooks[0].async, true)
      assert.equal(hooks.SessionEnd[0].hooks[0].async, undefined)
      assert.match(hooks.Stop[0].hooks[0].command, /work-record\.mjs" --agent claude$/)
      assert.deepEqual(Object.keys(read('.codex/hooks.json').hooks), ['SessionStart', 'Stop', 'SessionEnd'])
      assert.equal(paid(), 'subscription')
      const before = readFileSync(file('.claude/settings.json'), 'utf8')
      const again = run('install', '--paid', 'api')
      assert.match(again.stdout, /already wired claude/)
      assert.equal(readFileSync(file('.claude/settings.json'), 'utf8'), before)
      assert.equal(paid(), 'api')
    }))

  it('asks how agents are paid for and refuses a folder without git', () =>
    inside(({ box, file, run }) => {
      for (const more of [[], ['--paid', 'cash']]) {
        const refused = run('install', ...more)
        assert.equal(refused.code, 1)
        assert.match(refused.stderr, /--paid api/)
      }
      assert.equal(existsSync(file('.claude')), false)
      const outside = cli(['hooks', 'install', '--work-record', '--paid', 'api', '--project', box.home], {
        env: box.env
      })
      assert.equal(outside.code, 1)
      assert.match(outside.stderr, /not a git repository/)
    }))

  it('stops for one person and leaves the files, and writes nothing with --dry-run', () =>
    inside(({ file, run, paid }) => {
      const dry = run('install', '--paid', 'api', '--dry-run')
      assert.match(dry.stdout, /would copy/)
      assert.equal(existsSync(file(HOOK)), false)
      assert.equal(paid(), null)
      run('install', '--paid', 'api')
      assert.match(run('install', '--paid', 'off').stdout, /off for you/)
      assert.equal(paid(), null)
      assert.ok(existsSync(file(HOOK)))
      assert.match(run('status').stdout, /wired for claude, codex; for you: off/)
      assert.match(run('install', '--paid', 'off').stdout, /it was not on/)
    }))

  it('never writes the backup of a settings file through a link', { skip: process.platform === 'win32' }, () =>
    inside(({ box, file, run }) => {
      const outside = path.join(box.dir, 'outside.json')
      mkdirSync(file('.claude'))
      writeFileSync(file('.claude/settings.json'), '{"model":"x"}')
      symlinkSync(outside, file('.claude/settings.json.bak-agent-skills'))
      assert.equal(run('install', '--paid', 'api').code, 0)
      assert.equal(existsSync(outside), false)
    })
  )

  it('follows the main checkout in a linked worktree', () =>
    inside(({ box, run, paid }) => {
      writeFileSync(path.join(box.project, 'a.txt'), 'a')
      git(['add', 'a.txt'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'first'], { cwd: box.project, env: box.env })
      const tree = path.join(box.dir, 'tree')
      git(['worktree', 'add', '-q', '-b', 'feat/x', tree], { cwd: box.project, env: box.env })
      run('install', '--paid', 'api')
      assert.equal(paid(tree), 'api')
      assert.equal(gitPlaces(tree).branch, 'feat/x')
    }))

  it('names the issue the branch reports to, or says that there is none', () =>
    inside(({ box, run }) => {
      git(['checkout', '-q', '-b', 'feat/web-1'], { cwd: box.project, env: box.env })
      assert.match(run('install', '--paid', 'api').stdout, /no single task .* names the branch feat\/web-1/)
      const dir = path.join(box.project, '.tasks', 'WEB-1')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, '.fetch.json'), '{"tracker":"skribly","key":"WEB-1"}')
      writeFileSync(path.join(dir, 'STATE.md'), '---\nbranch: feat/web-1\n---\n')
      assert.match(run('status').stdout, /the branch feat\/web-1 reports to WEB-1/)
      assert.match(run('status', '--lang', 'pl').stdout, /gałąź feat\/web-1 wysyła do zadania WEB-1/)
      run('install', '--paid', 'off')
      assert.doesNotMatch(run('status').stdout, /WEB-1/)
    }))

  it('says how many sessions wait for another token', () =>
    inside(({ box, run }) => {
      Object.assign(box.env, { SKRIBLY_TRACKER_URL: 'https://tracker.test', SKRIBLY_TRACKER_TOKEN: 'new' })
      run('install', '--paid', 'api')
      assert.doesNotMatch(run('status').stdout, /another address or token/)
      const dir = path.join(configDir(box.env), 'work-record')
      mkdirSync(dir, { recursive: true })
      const seal = { salt: 'a', hash: 'of the old token' }
      const runs = [{ seal, entries: [{ kind: 'checks', body: {} }] }]
      writeFileSync(path.join(dir, `${'a'.repeat(32)}.json`), JSON.stringify({ agent: 'claude', runs }))
      assert.match(run('status').stdout, /recorded with another address or token: 1;/)
      assert.match(run('status', '--lang', 'pl').stdout, /przy innym adresie lub tokenie: 1;/)
    }))

  it('uninstalls only itself, and says the status in Polish', () =>
    inside(({ box, file, read, run, paid }) => {
      installPortableGuard(box.project)
      run('install', '--paid', 'subscription')
      assert.match(run('status', '--lang', 'pl').stdout, /zapis pracy .*aktualny.*dla Ciebie: abonament/)
      const part = run('uninstall', '--agents', 'codex')
      assert.match(part.stdout, /removed the codex hook/)
      assert.ok(existsSync(file(HOOK)))
      assert.equal(paid(), 'subscription')
      assert.match(run('uninstall').stdout, /your choice for this project is forgotten/)
      assert.equal(existsSync(file(HOOK)), false)
      assert.deepEqual(Object.keys(read('.claude/settings.json').hooks), ['PreToolUse'])
      assert.equal(paid(), null)
      assert.match(run('uninstall').stdout, /no agent-skills work record hook found/)
    }))
})
