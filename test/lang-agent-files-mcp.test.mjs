/*
 * This file tests the Polish output of `agent-files` and `mcp-smoke`, whose words live in
 * cli/lang/<lang>/agent-files.json and mcp-smoke.json: the same keys and placeholders in both languages, each command
 * in Polish, and English by default and with --json.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, REPO, sandbox } from './helpers.mjs'

const words = (lang, group) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, `${group}.json`), 'utf8'))
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('agent-files and mcp-smoke in Polish', () => {
  it('has the same keys and placeholders in English and Polish', () => {
    for (const group of ['agent-files', 'mcp-smoke']) {
      const en = words('en', group)
      const pl = words('pl', group)
      assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort(), group)
      for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
    }
  })

  it('speaks Polish in each command and English by default', () => {
    const box = sandbox()
    try {
      const pl = ['--lang', 'pl']
      const run = (...args) => cli([...args, '--project', box.project], { env: box.env })
      assert.match(run('agent-files', ...pl).out, /nie ma AGENTS\.md w /)
      assert.match(run('mcp-smoke', ...pl).stdout, /ten projekt nie konfiguruje żadnego serwera MCP/)
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Demo\n')
      const dry = run('agent-files', '--dry-run', ...pl)
      assert.equal(dry.code, 0, dry.out)
      assert.match(dry.stdout, /^Próba: agent-files z AGENTS\.md w /)
      assert.match(dry.stdout, /czytają AGENTS\.md bezpośrednio/)
      assert.match(dry.stdout, /\(nic nie zapisano\)\.$/m)
      assert.match(run('agent-files', '--check', ...pl).stdout, /brakuje/)
      assert.match(run('agent-files', '--dry-run').stdout, /^Dry run: agent-files from AGENTS\.md/)
      mkdirSync(path.join(box.project, '.cursor'))
      writeFileSync(
        path.join(box.project, '.cursor', 'mcp.json'),
        JSON.stringify({ mcpServers: { r: { url: 'https://x.test' } } })
      )
      assert.match(run('mcp-smoke', ...pl).stdout, /^skip +r +serwer zdalny, bez kontaktu/)
      assert.match(run('mcp-smoke', '--json', ...pl).stdout, /remote server, not contacted/)
    } finally {
      box.cleanup()
    }
  })
})
