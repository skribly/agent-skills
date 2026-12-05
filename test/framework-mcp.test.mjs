/*
 * Tests of the official framework MCP servers that `init` offers and `init --mcp` adds (cli/lib/framework-mcp.mjs):
 * detection by dependency and file, one entry per agent config in the shape each agent reads, a server the person
 * configured kept as it is, a second run that changes nothing, and the result read back by `mcp-smoke --dry-run`.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { addFrameworkMcp, frameworkMcp } from '../cli/lib/framework-mcp.mjs'
import { codexServers, readServers } from '../cli/lib/mcp-smoke.mjs'
import { cli, sandbox } from './helpers.mjs'

const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), typeof text === 'string' ? text : JSON.stringify(text, null, 2))
}
const readJson = (dir, rel) => JSON.parse(readFileSync(path.join(dir, rel), 'utf8'))

describe('framework MCP servers', () => {
  it('detects the servers by dependency and file', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'app')
      write(dir, 'package.json', { dependencies: { next: '16.3.0', nuxt: '4.0.0' } })
      write(dir, 'go.mod', 'module x\n')
      write(dir, 'composer.json', { require: { 'laravel/framework': '^12.0' } })
      assert.deepEqual(
        frameworkMcp(dir).map((o) => [o.name, o.because]),
        [
          ['next-devtools', 'next'],
          ['nuxt', 'nuxt'],
          ['gopls', 'go.mod']
        ],
        'Laravel Boost is offered only once laravel/boost is installed'
      )
    } finally {
      box.cleanup()
    }
  })

  it('writes each agent config in its own shape, keeps a hand-set server and a second run changes nothing', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'app')
      write(dir, 'package.json', { dependencies: { svelte: '5.0.0', nuxt: '4.0.0' } })
      write(dir, '.mcp.json', { mcpServers: { svelte: { command: 'node', args: ['mine.js'] } } })
      write(dir, '.codex/config.toml', 'model = "x"\n')
      const offers = frameworkMcp(dir)
      const targets = ['claude', 'cursor', 'copilot', 'codex', 'gemini', 'antigravity', 'zed']
      const first = addFrameworkMcp(dir, offers, targets)
      assert.deepEqual(readJson(dir, '.mcp.json').mcpServers, {
        svelte: { command: 'node', args: ['mine.js'] },
        nuxt: { type: 'http', url: 'https://nuxt.com/mcp' }
      })
      assert.deepEqual(readJson(dir, '.cursor/mcp.json').mcpServers.svelte, {
        command: 'npx',
        args: ['-y', '@sveltejs/mcp']
      })
      assert.deepEqual(readJson(dir, '.vscode/mcp.json').servers.nuxt, { type: 'http', url: 'https://nuxt.com/mcp' })
      assert.deepEqual(readJson(dir, '.gemini/settings.json').mcpServers.nuxt, { httpUrl: 'https://nuxt.com/mcp' })
      const toml = readFileSync(path.join(dir, '.codex/config.toml'), 'utf8')
      assert.equal(
        toml,
        'model = "x"\n\n[mcp_servers.svelte]\ncommand = "npx"\nargs = ["-y", "@sveltejs/mcp"]\n\n[mcp_servers.nuxt]\nurl = "https://nuxt.com/mcp"\n'
      )
      assert.ok(existsSync(path.join(dir, '.mcp.json.bak-agent-skills')))
      assert.deepEqual(
        first.find((r) => r.target === 'zed'),
        { target: 'zed', action: 'manual', file: null }
      )
      assert.equal(first.filter((r) => r.target === 'antigravity').length, 0, 'one write per file')
      const second = addFrameworkMcp(dir, offers, targets)
      assert.ok(second.every((r) => !r.added?.length))
      assert.equal(readFileSync(path.join(dir, '.codex/config.toml'), 'utf8'), toml)
      const { servers } = readServers(dir)
      assert.ok(servers.some((s) => s.name === 'svelte' && s.command === 'npx'))
      assert.deepEqual(codexServers(toml).svelte, { command: 'npx', args: ['-y', '@sveltejs/mcp'] })
      assert.ok(servers.some((s) => s.name === 'nuxt' && s.remote))
    } finally {
      box.cleanup()
    }
  })

  it('init offers the servers and adds them only with --mcp, then mcp-smoke --dry-run lists them', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'web')
      write(dir, 'package.json', { dependencies: { '@angular/core': '20.0.0' } })
      const offered = cli(['init', '--project', dir, '--agents', 'claude'], { env: box.env })
      assert.equal(offered.code, 0, offered.out)
      assert.match(
        offered.stdout,
        /^MCP servers offered: Angular \(angular-cli\) · add them with agent-skills init --mcp/m
      )
      assert.ok(!existsSync(path.join(dir, '.mcp.json')))
      const added = cli(['init', '--project', dir, '--agents', 'claude', '--mcp'], { env: box.env })
      assert.equal(added.code, 0, added.out)
      assert.match(
        added.stdout,
        /^MCP servers: Angular \(angular-cli\) · \.mcp\.json \+1 · check: agent-skills mcp-smoke$/m
      )
      assert.deepEqual(readJson(dir, '.mcp.json').mcpServers['angular-cli'], {
        command: 'npx',
        args: ['-y', '@angular/cli', 'mcp']
      })
      const smoke = cli(['mcp-smoke', '--project', dir, '--dry-run'], { env: box.env })
      assert.match(smoke.stdout, /angular-cli/)
      const again = cli(['init', '--project', dir, '--agents', 'claude', '--mcp'], { env: box.env })
      assert.match(again.stdout, /already configured/)
      assert.match(again.stdout, /Nothing changed: the project was already set up\./)
    } finally {
      box.cleanup()
    }
  })
})
