/*
 * The guard refuses a command longer than MAX_COMMAND_LENGTH instead of spending minutes on it: its regular
 * expressions rescan the rest of the line at every match. A command at the limit is still judged, and the hook
 * answers a long one at once with exit code 2.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluateGuard, MAX_COMMAND_LENGTH } from '../shared/scripts/guard.mjs'

const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/scripts/guard.mjs')
const judge = (command) =>
  evaluateGuard(
    { cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command } },
    { currentBranch: 'develop' }
  )

describe('guard command length', () => {
  it('refuses a command above the limit at once, also one built to be slow', () => {
    const started = Date.now()
    for (const command of [
      `git commit -m "${'Co-Authored-By:'.repeat(Math.ceil(MAX_COMMAND_LENGTH / 14) + 10)}"`,
      'git push \\'.repeat(Math.ceil(MAX_COMMAND_LENGTH / 10) + 10),
      `echo ${'a'.repeat(MAX_COMMAND_LENGTH)}`
    ]) {
      const result = judge(command)
      assert.equal(result.allow, false)
      assert.match(result.reason, /longer than 65536 characters/u)
    }
    assert.ok(Date.now() - started < 2000, 'the refusal does not scan the command')
  })

  it('still judges a command at the limit', () => {
    const quiet = `echo ${'a'.repeat(MAX_COMMAND_LENGTH - 5)}`
    assert.equal(quiet.length, MAX_COMMAND_LENGTH)
    assert.equal(judge(quiet).allow, true)
    const push = `git push origin main; echo ${'a'.repeat(1000)}`
    assert.match(judge(push).reason, /direct push to main/u)
  })

  it('exits 2 through the hook for a long command', () => {
    const result = spawnSync(process.execPath, [GUARD, '--agent', 'claude', '--branch', 'develop'], {
      input: JSON.stringify({
        cwd: '/tmp',
        tool_name: 'Bash',
        tool_input: { command: 'x'.repeat(MAX_COMMAND_LENGTH + 1) }
      }),
      encoding: 'utf8',
      timeout: 20_000
    })
    assert.equal(result.status, 2)
    assert.match(result.stderr, /longer than/u)
  })
})
