/*
 * The guard hook refuses a payload that is JSON but not an object. `null`, an array, a number or a string parsed, and
 * the hook then judged no tool call and exited 0, so the call went through unjudged. An object payload is judged as
 * before.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/scripts/guard.mjs')
const run = (input) => spawnSync(process.execPath, [GUARD], { input, encoding: 'utf8', timeout: 20000 })

describe('guard with a payload that is not an object', () => {
  it('refuses null, an array, a number, a string and a boolean', () => {
    for (const input of ['null', '[]', '[{"tool_name":"Bash"}]', '5', '"x"', 'true']) {
      const result = run(input)
      assert.equal(result.status, 2, `input ${input}`)
      assert.match(result.stderr, /not an object/)
    }
  })

  it('still judges an object payload', () => {
    const ok = { cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command: 'ls' } }
    const bad = { cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }
    assert.equal(run(JSON.stringify(ok)).status, 0)
    assert.equal(run(JSON.stringify(bad)).status, 2)
  })
})
