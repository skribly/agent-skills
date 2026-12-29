/*
 * The server check removes brackets around TOML section names by reading from both ends.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../cli/lib/mcp-smoke.mjs', import.meta.url), 'utf8')
const codexServers = new Function(
  'tomlValue',
  `${source.slice(source.indexOf('export function codexServers('), source.indexOf('export function readServers(')).replace('export function', 'function')}
return codexServers`
)((value) => value.trim())

const tomlValue = (value) => value.trim()

function earlierServers(text) {
  const servers = {}
  let current = null
  let sub = null
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      const name = line.replace(/^\[+|\]+$/g, '').trim()
      const parts = name.split('.').map((p) => p.trim().replace(/^"|"$/g, ''))
      if (parts[0] === 'mcp_servers' && parts[1]) {
        current = servers[parts[1]] ??= {}
        sub = parts[2] || null
      } else current = null
      continue
    }
    if (!current) continue
    const at = line.indexOf('=')
    if (at < 0) continue
    const key = line.slice(0, at).trim()
    const value = tomlValue(line.slice(at + 1))
    if (sub) (current[sub] ??= {})[key] = value
    else current[key] = value
  }
  return servers
}

describe('brackets around server configuration sections', () => {
  it('reads the same servers as the earlier pattern', () => {
    const values = ['', ']', ']]', '[', '[[', ' ]', '] ', ']x', 'x]', 'x]]y']
    for (const a of ['[', '[[', '[ [']) {
      for (const b of values) {
        for (const c of ['', ']', ']]', '.env', '"].']) {
          const input = `${a}mcp_servers.server${b}${c}\ncommand = example\n[${b}]`
          assert.deepEqual(codexServers(input), earlierServers(input), JSON.stringify(input))
        }
      }
    }
    assert.deepEqual(
      JSON.parse(JSON.stringify(codexServers('[mcp_servers.one]\ncommand = run\n[mcp_servers.one.env]\nA = b'))),
      { one: { command: 'run', env: { A: 'b' } } }
    )
  })

  it('reads a long section name with many closing brackets in one pass', () => {
    const name = `${']'.repeat(100_000)}server`
    const started = Date.now()
    const servers = codexServers(`[[mcp_servers.${name}]]\ncommand = run`)
    assert.equal(servers[name]?.command, 'run')
    assert.ok(Date.now() - started < 1000)
  })
})
