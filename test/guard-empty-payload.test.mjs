/*
 * The guard hook refuses a call that comes with no payload at all. An empty or blank standard input used to end in
 * exit code 0, so a hook that lost its input (a broken wrapper, a closed pipe) let every tool call through unjudged.
 * A malformed payload was already refused; an empty one is refused the same way.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/scripts/guard.mjs')
const run = (input) => spawnSync(process.execPath, [GUARD], { input, encoding: 'utf8', timeout: 20000 })

describe('guard without a payload', () => {
  it('refuses an empty and a blank input', () => {
    for (const input of ['', '  \n']) {
      const result = run(input)
      assert.equal(result.status, 2, `input ${JSON.stringify(input)}`)
      assert.match(result.stderr, /no payload/)
    }
  })

  it('still lets a harmless call through', () => {
    const payload = { cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command: 'ls' } }
    assert.equal(run(JSON.stringify(payload)).status, 0)
  })
})
