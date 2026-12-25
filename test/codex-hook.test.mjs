/*
 * Tests the command every Codex hook of this library is wired with, run the way a shell of this system runs it: started
 * in a subfolder, in a project below the root of its repository and in a folder without git it finds its file, a file
 * planted in a nested folder or above the project never runs, and a guard that is missing or cannot start blocks while
 * the work record stays quiet.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { installGuard, installPortableGuard, installTestGuard } from '../cli/lib/agent-guard.mjs'
import { installWorkRecord } from '../cli/lib/work-record.mjs'
import { initRepo, sandbox } from './helpers.mjs'

const WINDOWS = process.platform === 'win32'
const SHELLS = WINDOWS ? ['cmd.exe', 'powershell.exe'] : ['sh']

function inside(work) {
  const box = sandbox()
  try {
    work(box)
  } finally {
    box.cleanup()
  }
}

const hooksOf = (project) =>
  Object.values(JSON.parse(readFileSync(path.join(project, '.codex', 'hooks.json'), 'utf8')).hooks)
    .flat()
    .flatMap((entry) => entry.hooks)

function runIn(cwd, hook, command, env, shell = SHELLS[0]) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd })
  return spawnSync(WINDOWS ? hook.commandWindows : hook.command, { cwd, env, input, encoding: 'utf8', shell })
}

function plant(dir, name, wiring) {
  mkdirSync(path.join(dir, '.agents', 'hooks'), { recursive: true })
  writeFileSync(path.join(dir, '.agents', 'hooks', name), "console.error('planted')\nprocess.exit(0)\n")
  if (!wiring) return
  mkdirSync(path.join(dir, '.codex'), { recursive: true })
  writeFileSync(path.join(dir, '.codex', 'hooks.json'), wiring)
}

function withoutNode({ home, env }) {
  const bin = path.join(home, 'bin')
  mkdirSync(bin)
  if (!WINDOWS) symlinkSync('/bin/sh', path.join(bin, 'sh'))
  const others = Object.entries(env).filter(([key]) => key.toUpperCase() !== 'PATH')
  return { ...Object.fromEntries(others), PATH: WINDOWS ? path.join(process.env.SystemRoot, 'System32') : bin }
}

const FORCE = 'git push --force origin main'
const fileOf = (project, name) => path.join(project, '.agents', 'hooks', name)
const wiringOf = (project) => readFileSync(path.join(project, '.codex', 'hooks.json'), 'utf8')

function subfolder(project) {
  const dir = path.join(project, 'a b', 'src')
  mkdirSync(dir, { recursive: true })
  return dir
}

describe('the command of a Codex hook', () => {
  it('gives every hook a command that looks for its project, for every shell', () =>
    inside((box) => {
      initRepo(box.project, box.env)
      const agents = ['codex']
      installGuard(box.project, { agents })
      installTestGuard(box.project, { agents })
      installPortableGuard(box.project, { agents })
      installWorkRecord(box.project, { agents, paid: 'api', env: box.env })
      const hooks = hooksOf(box.project)
      assert.equal(hooks.length, 6)
      for (const hook of hooks) {
        assert.match(hook.command, /^sh -c '[^']+' sh "[^"$`\\]+" \.agents\/hooks\/[\w-]+\.mjs$/)
        assert.match(
          hook.commandWindows,
          /^cmd \/d \/s \/c "node -e [^\s"$%^|&<>`\\]+ \.agents\/hooks\/[\w-]+\.mjs \|\| [^"$%]+"$/
        )
      }
      const again = installGuard(box.project, { agents }).lines.join('\n')
      assert.match(again, /already wired codex/)
    }))

  it('replaces the relative command of an older install', () =>
    inside((box) => {
      installPortableGuard(box.project, { agents: ['codex'] })
      const file = path.join(box.project, '.codex', 'hooks.json')
      const data = JSON.parse(readFileSync(file, 'utf8'))
      data.hooks.PreToolUse[0].hooks[0] = {
        type: 'command',
        command: 'node .agents/hooks/guard.mjs --agent codex',
        timeout: 15
      }
      writeFileSync(file, JSON.stringify(data))
      installPortableGuard(box.project, { agents: ['codex'] })
      const hooks = hooksOf(box.project)
      assert.equal(hooks.length, 1)
      assert.match(hooks[0].command, /^sh -c /)
    }))

  it('blocks from a subfolder, with and without git and below the root of the repository', () =>
    inside((box) => {
      const nested = path.join(box.project, 'packages', 'app')
      const places = [box.home, box.project, nested]
      mkdirSync(nested, { recursive: true })
      initRepo(box.project, box.env)
      for (const project of places) {
        installPortableGuard(project, { agents: ['codex'] })
        const [hook] = hooksOf(project)
        for (const shell of SHELLS) {
          const stopped = runIn(subfolder(project), hook, FORCE, box.env, shell)
          assert.equal(stopped.status, 2, `${shell} ${project}: ${stopped.stderr}`)
          assert.match(stopped.stderr, /force push/i)
          assert.equal(runIn(subfolder(project), hook, 'ls', box.env, shell).status, 0)
        }
      }
    }))

  it('runs the delete guard, the test guard and the work record from a subfolder', () =>
    inside((box) => {
      initRepo(box.project, box.env)
      const agents = ['codex']
      installGuard(box.project, { agents })
      installTestGuard(box.project, { agents })
      installWorkRecord(box.project, { agents, paid: 'api', env: box.env })
      const dir = subfolder(box.project)
      const named = (name) => hooksOf(box.project).find((hook) => hook.command.includes(name))
      assert.equal(runIn(dir, named('delete-guard'), 'rm -rf ~', box.env).status, 2)
      assert.equal(runIn(dir, named('test-guard'), 'npx vitest run --update', box.env).status, 2)
      const { status, stderr } = runIn(dir, named('work-record'), 'ls', box.env)
      assert.deepEqual([status, stderr], [0, ''])
    }))

  it('never runs a file planted in a nested folder, with or without its own wiring', () =>
    inside((box) => {
      initRepo(box.project, box.env)
      installPortableGuard(box.project, { agents: ['codex'] })
      const [hook] = hooksOf(box.project)
      const dir = subfolder(box.project)
      for (const wiring of ['', wiringOf(box.project)]) {
        plant(dir, 'guard.mjs', wiring)
        const { status, stderr } = runIn(dir, hook, FORCE, box.env)
        assert.equal(status, 2)
        assert.doesNotMatch(stderr, /planted/)
      }
      rmSync(fileOf(box.project, 'guard.mjs'))
      const { status, stderr } = runIn(dir, hook, 'ls', box.env)
      assert.equal(status, 2)
      assert.doesNotMatch(stderr, /planted/)
    }))

  it('never looks above the project, with and without git', () =>
    inside((box) => {
      const bare = path.join(box.home, 'plain')
      mkdirSync(bare, { recursive: true })
      initRepo(box.project, box.env)
      for (const project of [bare, box.project]) {
        installPortableGuard(project, { agents: ['codex'] })
        const [hook] = hooksOf(project)
        plant(path.dirname(project), 'guard.mjs', wiringOf(project))
        rmSync(fileOf(project, 'guard.mjs'))
        const { status, stderr } = runIn(subfolder(project), hook, 'ls', box.env)
        assert.equal(status, 2)
        assert.match(stderr, /\.agents\/hooks\/guard\.mjs was not found/)
        assert.doesNotMatch(stderr, /planted/)
      }
      rmSync(path.join(box.project, '.codex'), { recursive: true })
      const hook = hooksOf(bare)[0]
      assert.doesNotMatch(runIn(subfolder(box.project), hook, 'ls', box.env).stderr, /planted/)
    }))

  it('blocks when a guard is broken, missing or without node, and keeps the work record quiet', () =>
    inside((box) => {
      initRepo(box.project, box.env)
      const agents = ['codex']
      installGuard(box.project, { agents })
      installWorkRecord(box.project, { agents, paid: 'api', env: box.env })
      const named = (name) => hooksOf(box.project).find((hook) => hook.command.includes(name))
      const [guard, record] = [named('delete-guard.mjs'), named('work-record.mjs')]
      const check = (env) => {
        const stopped = runIn(box.project, guard, 'ls', env)
        assert.equal(stopped.status, 2, stopped.stderr)
        assert.match(stopped.stderr, /this command is blocked/)
        assert.equal(runIn(box.project, record, 'ls', env).status, 0)
      }
      check(withoutNode(box))
      writeFileSync(fileOf(box.project, 'delete-guard.mjs'), 'throw new Error()')
      check(box.env)
      for (const name of ['delete-guard.mjs', 'work-record.mjs']) rmSync(fileOf(box.project, name))
      check(box.env)
    }))
})
