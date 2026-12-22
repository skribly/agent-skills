/*
 * The guard checks every rm of a command line, not only the first one: a harmless rm in front of `rm -rf /` must
 * not hide it.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluateGuard } from '../shared/scripts/guard.mjs'

const run = (command) =>
  evaluateGuard(
    { cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command } },
    { agent: 'claude', currentBranch: 'develop' }
  )

describe('guard rm checks', () => {
  for (const command of [
    'rm -rf /',
    'rm a; rm -rf /',
    'rm -f a && rm -rf /home',
    'echo x | rm tmp; rm -rf ~',
    'rm a\nrm -rf /'
  ])
    it(`refuses ${JSON.stringify(command)}`, () => {
      const result = run(command)
      assert.equal(result.allow, false)
      assert.match(result.reason, /rm -rf outside the repository/u)
    })

  for (const command of ['rm a; rm -rf build', 'rm -rf node_modules && rm -f x', 'git rm file; rm -f y'])
    it(`allows ${JSON.stringify(command)}`, () => {
      assert.equal(run(command).allow, true)
    })
})
