/*
 * Tests `agent-skills mcp-smoke` with a fake stdio MCP server: servers read from every supported config file, one
 * line per server, the read-only tool called, remote servers skipped, a hanging or crashing server reported as a
 * failure with exit 1, ${VAR} expansion and --dry-run starting nothing.
 */

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { codexServers, expand, readServers } from '../cli/lib/mcp-smoke.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const SERVER = path.join(REPO, 'test', 'fixtures', 'fake-mcp-server.mjs')
const NODE = process.execPath.split(path.sep).join('/')
const write = (box, rel, data) => {
  const file = path.join(box.project, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data))
}

describe('mcp-smoke', () => {
  it('reads servers from every agent config, once each', () => {
    const box = sandbox()
    try {
      write(box, '.mcp.json', {
        mcpServers: { notes: { command: 'node', args: ['s.mjs'] }, docs: { type: 'http', url: 'https://x.test/mcp' } }
      })
      write(box, '.cursor/mcp.json', { mcpServers: { notes: { command: 'node', args: ['s.mjs'] } } })
      write(box, '.gemini/settings.json', { mcpServers: { g: { command: 'g-server' } } })
      write(box, '.vscode/mcp.json', { servers: { v: { type: 'stdio', command: 'v-server', args: ['--x'] } } })
      write(box, 'opencode.json', {
        mcp: { o: { type: 'local', command: ['o-server', '--stdio'], environment: { A: '1' } } }
      })
      write(
        box,
        '.codex/config.toml',
        '[mcp_servers.c]\ncommand = "c-server"\nargs = ["--a", "b"]\n\n[mcp_servers.c.env]\nKEY = "v"\n\n[other]\nx = 1\n'
      )
      const { servers } = readServers(box.project)
      assert.deepEqual(
        servers.map((s) => [s.name, s.source, s.remote ? 'remote' : [s.command, ...s.args].join(' ')]),
        [
          ['notes', '.mcp.json', 'node s.mjs'],
          ['docs', '.mcp.json', 'remote'],
          ['g', '.gemini/settings.json', 'g-server'],
          ['v', '.vscode/mcp.json', 'v-server --x'],
          ['o', 'opencode.json', 'o-server --stdio'],
          ['c', '.codex/config.toml', 'c-server --a b']
        ]
      )
      assert.deepEqual(codexServers('[mcp_servers.c.env]\nKEY = "v"\n').c.env, { KEY: 'v' })
      assert.equal(expand('${A}-${B:-two}-${C}', { A: 'one' }), 'one-two-')
    } finally {
      box.cleanup()
    }
  })

  it('starts each local server, lists its tools, calls the read-only tool and reports one line each', () => {
    const box = sandbox()
    try {
      write(box, '.mcp.json', {
        mcpServers: {
          good: { command: NODE, args: [SERVER] },
          named: { command: NODE, args: [SERVER, '--env'], env: { SMOKE_VALUE: '${SMOKE_FROM:-fallback}' } },
          remote: { type: 'sse', url: 'https://example.test/sse' },
          hang: { command: NODE, args: [SERVER, '--hang'] },
          crash: { command: NODE, args: [SERVER, '--crash'] }
        }
      })
      const r = cli(['mcp-smoke', '--project', box.project, '--timeout', '2'], { env: box.env })
      assert.equal(r.code, 1, r.out)
      const lines = r.stdout.trim().split('\n')
      assert.equal(lines.length, 5)
      assert.match(lines[0], /^ok +good +2 tools, called list_notes +\[\.mcp\.json\]$/)
      assert.match(lines[1], /^ok +named +2 tools, called list_notes/)
      assert.match(lines[2], /^skip +remote +remote server, not contacted/)
      assert.match(lines[3], /^fail +hang +no answer within 2s during initialize/)
      assert.match(lines[4], /^fail +crash +exited \(3\) during initialize \(stderr: boom: missing token\)/)
      const one = cli(['mcp-smoke', '--project', box.project, '--server', 'good', '--no-call'], { env: box.env })
      assert.equal(one.code, 0, one.out)
      assert.match(one.stdout, /2 tools, call skipped/)
      const dry = cli(['mcp-smoke', '--project', box.project, '--dry-run'], { env: box.env })
      assert.equal(dry.code, 0)
      assert.match(dry.stdout, /^would good +.+fake-mcp-server\.mjs/m)
    } finally {
      box.cleanup()
    }
  })

  it('says when nothing is configured and refuses a relative program outside the project', () => {
    const box = sandbox()
    try {
      assert.match(cli(['mcp-smoke', '--project', box.project], { env: box.env }).stdout, /no MCP server configured/)
      write(box, '.mcp.json', { mcpServers: { out: { command: '../elsewhere/server' } } })
      const r = cli(['mcp-smoke', '--project', box.project], { env: box.env })
      assert.equal(r.code, 1)
      assert.match(r.stdout, /outside the project/)
    } finally {
      box.cleanup()
    }
  })
})
