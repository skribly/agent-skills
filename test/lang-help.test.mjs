/*
 * This file tests the Polish help and the last English-only lines of init and install: `help --lang pl` (or
 * AGENT_SKILLS_LANG=pl) prints cli/lang/pl/help.txt, which names the same commands, options and examples as the
 * English one; `targets`, the "Try it" hints, the MCP offer and the docs index line of init speak Polish with
 * --lang pl and keep their English text by default.
 */

import assert from 'node:assert/strict'
import { cpSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { describeTargets, usageHint } from '../cli/lib/adapters.mjs'
import { formatMcpOffers } from '../cli/lib/framework-mcp.mjs'
import { text } from '../cli/lib/lang.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const helpFile = (lang) => readFileSync(path.join(REPO, 'cli', 'lang', lang, 'help.txt'), 'utf8')
const commands = (help) =>
  help
    .split('\n')
    .filter((l) => /^ {2}[a-z]/.test(l) && !l.startsWith('  agent-skills') && !l.startsWith('  npx'))
    .map((l) =>
      l
        .trim()
        .split(/\s{2,}/)[0]
        .replace('[opcje]', '[options]')
    )
const options = (help) => [...new Set(help.match(/--[a-z][a-z-]*/g))].sort()
const examples = (help) => help.split('\n').filter((l) => /^ {2}(agent-skills|npx) /.test(l))

describe('help in Polish', () => {
  it('names the same commands, options and examples in both languages', () => {
    const en = helpFile('en')
    const pl = helpFile('pl')
    assert.deepEqual(commands(pl), commands(en))
    assert.deepEqual(options(pl), options(en))
    assert.deepEqual(examples(pl), examples(en))
    assert.ok(commands(en).includes('targets [--scope user|project] [--lang en|pl]'))
  })

  it('prints the English help by default and the Polish one with --lang pl or AGENT_SKILLS_LANG', () => {
    const box = sandbox()
    try {
      const en = cli(['help'], { env: { ...box.env, LANG: 'pl_PL.UTF-8' } })
      assert.equal(en.code, 0)
      assert.match(en.stdout, /^agent-skills \d+\.\d+\.\d+: portable skills for coding agents$/m)
      assert.doesNotMatch(en.stdout, /\{version\}/)
      const pl = cli(['help', '--lang', 'pl'], { env: box.env })
      assert.match(pl.stdout, /^agent-skills \d+\.\d+\.\d+: przenośne skille dla agentów programistycznych$/m)
      assert.match(pl.stdout, /^Użycie: agent-skills <polecenie> \[opcje\]$/m)
      const env = cli(['--help'], { env: { ...box.env, AGENT_SKILLS_LANG: 'pl' } })
      assert.equal(env.stdout, pl.stdout)
      const bad = cli(['help', '--lang', 'de'], { env: box.env })
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /^agent-skills: unknown language "de"/)
    } finally {
      box.cleanup()
    }
  })
})

describe('targets, hints and init lines in Polish', () => {
  it('translates the notes of targets and keeps the paths', () => {
    const en = describeTargets('project')
    const pl = describeTargets('project', text('pl'))
    assert.equal(en.cursor, '.agents/skills/<name>  (rules: .cursor/rules/<name>.mdc)')
    assert.equal(pl.cursor, '.agents/skills/<name>  (reguły: .cursor/rules/<name>.mdc)')
    assert.match(pl.gemini, /\.gemini\/commands\/<name>\.toml {2}\(starsza wersja\)$/)
    assert.match(pl.aider, /^bez folderu skilli; agent-files --agents aider/)
    assert.equal(Object.keys(pl).join(), Object.keys(en).join())
    const run = cli(['targets', '--scope', 'project', '--lang', 'pl'])
    assert.match(run.stdout, /^roo {10}zarchiwizowany \(2026-05-15\)/m)
  })

  it('gives the "Try it" hints in Polish', () => {
    assert.equal(usageHint('cursor', 'rules', 'task'), '@task (or picked automatically)')
    assert.equal(usageHint('cursor', 'rules', 'task', text('pl')), '@task (albo wybierane samo)')
    assert.equal(usageHint('copilot', 'rules', 'review', text('pl')), 'dołącz review.instructions.md w czacie')
    assert.equal(usageHint('windsurf', 'skills', 'task', text('pl')), '/task 123 albo @task')
    assert.equal(usageHint('codex', 'skills', 'task', text('pl')), '$task 123')
  })

  it('offers the MCP servers in Polish', () => {
    const offers = [{ label: 'Next.js', name: 'next-devtools' }]
    assert.deepEqual(formatMcpOffers(offers), [
      'MCP servers offered: Next.js (next-devtools) · add them with agent-skills init --mcp, then agent-skills mcp-smoke'
    ])
    assert.match(formatMcpOffers(offers, null, text('pl'))[0], /^Proponowane serwery MCP: Next\.js \(next-devtools\)/)
    const written = [
      { target: 'claude', file: '.mcp.json', added: ['next-devtools'] },
      { target: 'zed', action: 'manual', added: [] }
    ]
    assert.deepEqual(formatMcpOffers(offers, written, text('pl')), [
      'Serwery MCP: Next.js (next-devtools) · .mcp.json +1 · dodaj ręcznie dla: zed · sprawdzenie: agent-skills mcp-smoke'
    ])
    assert.deepEqual(formatMcpOffers(offers, [{ target: 'claude', file: '.mcp.json', added: [] }]), [
      'MCP servers: Next.js (next-devtools) · already configured · check: agent-skills mcp-smoke'
    ])
  })

  it('prints the docs index line of init in Polish and in English', () => {
    const box = sandbox()
    try {
      const project = path.join(box.dir, 'laravel-app')
      cpSync(path.join(REPO, 'test', 'fixtures', 'projects', 'laravel-app'), project, { recursive: true })
      const args = ['init', '--project', project, '--agents', 'claude', '--dry-run']
      const pl = cli([...args, '--lang', 'pl'], { env: box.env })
      assert.equal(pl.code, 0, pl.out)
      assert.match(
        pl.stdout,
        /^Indeks dokumentacji: .*AGENTS\.md (zostałby (utworzony|dodany|zaktualizowany)|aktualny) · /m
      )
      const en = cli(args, { env: box.env })
      assert.match(en.stdout, /^Docs index: .*AGENTS\.md (would be (created|added|updated)|up to date) · /m)
    } finally {
      box.cleanup()
    }
  })
})
