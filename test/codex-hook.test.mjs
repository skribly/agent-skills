/*
 * Tests the command every Codex hook of this library is wired with: started in a subfolder, in a project below the root
 * of its repository and in a folder without git it finds its file, and the guards still block there.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { installGuard, installPortableGuard, installTestGuard } from '../cli/lib/agent-guard.mjs'
import { installWorkRecord } from '../cli/lib/work-record.mjs'
import { initRepo, sandbox } from './helpers.mjs'

const POSIX = process.platform !== 'win32'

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

function runIn(cwd, hook, command, env) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd })
  return spawnSync('sh', ['-c', hook.command], { cwd, env, input, encoding: 'utf8' })
}

function subfolder(project) {
  const dir = path.join(project, 'a b', 'src')
  mkdirSync(dir, { recursive: true })
  return dir
}

describe('the command of a Codex hook', () => {
  it('gives every hook a command that searches upwards and a plain one for Windows', () =>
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
        assert.match(hook.command, /^sh -c '[^']+' sh \.agents\/hooks\/[\w-]+\.mjs$/)
        assert.match(hook.commandWindows, /^node \.agents\/hooks\/[\w-]+\.mjs --agent codex$/)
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

  it('blocks from a subfolder, with and without git and below the root of the repository', { skip: !POSIX }, () =>
    inside((box) => {
      const nested = path.join(box.project, 'packages', 'app')
      const places = [box.home, box.project, nested]
      mkdirSync(nested, { recursive: true })
      initRepo(box.project, box.env)
      for (const project of places) {
        installPortableGuard(project, { agents: ['codex'] })
        const [hook] = hooksOf(project)
        const stopped = runIn(subfolder(project), hook, 'git push --force origin main', box.env)
        assert.equal(stopped.status, 2, `${project}: ${stopped.stderr}`)
        assert.equal(runIn(subfolder(project), hook, 'ls', box.env).status, 0)
      }
    })
  )

  it('runs the delete guard, the test guard and the work record from a subfolder', { skip: !POSIX }, () =>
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
    })
  )
})
