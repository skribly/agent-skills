/*
 * Tests the --timeout flag of `agent-skills mcp-smoke`: a timeout longer than 2147483 seconds is refused with a message,
 * because timeout * 1000 would be above the largest delay a timer accepts (2147483647 ms) and Node would then fire the
 * timer after 1 ms, reporting a hanging server as "no answer" at once. A timeout within the limit is still accepted.
 */

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, sandbox } from './helpers.mjs'

const project = () => {
  const box = sandbox()
  mkdirSync(box.project, { recursive: true })
  writeFileSync(path.join(box.project, '.mcp.json'), JSON.stringify({ mcpServers: {} }))
  return box
}

describe('mcp-smoke --timeout limit', () => {
  it('refuses a timeout above 2147483 seconds', () => {
    const box = project()
    const r = cli(['mcp-smoke', '--project', box.project, '--timeout', '3000000'], { env: box.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /--timeout can be at most 2147483 seconds/)
  })

  it('still accepts a timeout within the limit', () => {
    const box = project()
    const r = cli(['mcp-smoke', '--project', box.project, '--timeout', '60'], { env: box.env })
    assert.equal(r.code, 0, r.out)
    assert.doesNotMatch(r.out, /at most/)
  })
})
