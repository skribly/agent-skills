/*
 * Tests of the rule-format adapters (cli/lib/rule-files.mjs and `agent-skills rules --write`): one file per
 * technology in the documented glob-scoped format of each agent, globs that keep the dictionary's meaning, a clear
 * refusal for agents without such a format, and files the person wrote that are kept unless --force.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { MARKER, RULE_FILE_AGENTS, ruleFiles, SKIPPED_AGENTS, toGlob, writeRuleFiles } from '../cli/lib/rule-files.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const head = (text) => text.split('\n---\n')[0]

describe('rule files', () => {
  it('writes one file per technology in the key each agent documents', () => {
    const files = ruleFiles(REPO, { agents: RULE_FILE_AGENTS, tech: ['go'] })
    const by = Object.fromEntries(files.map((f) => [f.agent, f]))
    const want = {
      claude: ['.claude/rules/agent-skills-go.md', /^paths:\n {2}- "\*\*\/\*\.go"$/m],
      cursor: ['.cursor/rules/agent-skills-go.mdc', /^globs: \*\*\/\*\.go\nalwaysApply: false$/m],
      copilot: ['.github/instructions/agent-skills-go.instructions.md', /^applyTo: "\*\*\/\*\.go"$/m],
      antigravity: ['.agents/rules/agent-skills-go.md', /^trigger: glob\nglobs: "\*\*\/\*\.go"$/m],
      devin: ['.devin/rules/agent-skills-go.md', /^trigger: glob\nglobs: "\*\*\/\*\.go"$/m],
      cline: ['.clinerules/agent-skills-go.md', /^paths:\n {2}- "\*\*\/\*\.go"$/m],
      kiro: ['.kiro/steering/agent-skills-go.md', /^inclusion: fileMatch\nfileMatchPattern: \["\*\*\/\*\.go"\]$/m],
      trae: ['.trae/rules/agent-skills-go.md', /^globs: \*\*\/\*\.go\nalwaysApply: false$/m],
      continue: ['.continue/rules/agent-skills-go.md', /^globs: \["\*\*\/\*\.go"\]\nalwaysApply: false$/m]
    }
    assert.deepEqual(Object.keys(by).sort(), Object.keys(want).sort())
    for (const [agent, [rel, key]] of Object.entries(want)) {
      assert.equal(by[agent].rel, rel)
      assert.ok(by[agent].text.startsWith('---\n'), `${agent} starts with front matter`)
      assert.match(head(by[agent].text), key, agent)
      assert.ok(by[agent].text.includes(MARKER))
      assert.match(
        by[agent].text,
        /^- \*\*go\/wrap-errors\*\* \(medium\): .+ Fix: .+ \[source\]\(https:\/\/go\.dev\/.+\)$/m
      )
    }
  })

  it('keeps slash patterns and makes the others match in any folder', () => {
    assert.equal(toGlob('*.py'), '**/*.py')
    assert.equal(toGlob('Dockerfile'), '**/Dockerfile')
    assert.equal(toGlob('.github/workflows/*.yml'), '.github/workflows/*.yml')
    assert.equal(toGlob('**/migrations/**'), '**/migrations/**')
    const [ci] = ruleFiles(REPO, { agents: ['claude'], tech: ['ci'] })
    assert.match(ci.text, /- "\.github\/workflows\/\*\.yml"/)
  })

  it('refuses agents without a documented glob-scoped format and names the ones with one', () => {
    for (const a of ['codex', 'augment', 'aider']) {
      assert.ok(SKIPPED_AGENTS[a])
      assert.throws(() => ruleFiles(REPO, { agents: [a] }), new RegExp(`no rule-file format for ${a} \\(`))
    }
    assert.throws(() => ruleFiles(REPO, { agents: ['claude'], tech: ['cobol'] }), /no rules for cobol/)
  })

  it('writes, reports up to date, keeps a file the person wrote and replaces it with --force', () => {
    const box = sandbox()
    try {
      const p = box.project
      const dry = cli(['rules', '--write', '--agents', 'cursor,kiro', '--tech', 'docker', '--project', p, '--dry-run'])
      assert.equal(dry.code, 0, dry.stderr)
      assert.match(dry.stdout, /^would write \.cursor\/rules\/agent-skills-docker\.mdc$/m)
      assert.ok(!existsSync(path.join(p, '.cursor')))
      const run = cli(['rules', '--write', '--agents', 'cursor,kiro', '--tech', 'docker', '--project', p])
      assert.match(run.stdout, /^2 rule file\(s\) for 2 agent\(s\)\.$/m)
      assert.ok(existsSync(path.join(p, '.kiro/steering/agent-skills-docker.md')))
      assert.match(
        cli(['rules', '--write', '--agents', 'cursor', '--tech', 'docker', '--project', p]).stdout,
        /^up to date /m
      )
      const own = path.join(p, '.claude/rules/agent-skills-go.md')
      mkdirSync(path.dirname(own), { recursive: true })
      writeFileSync(own, 'my own rules\n')
      const files = ruleFiles(REPO, { agents: ['claude'], tech: ['go'] })
      assert.equal(writeRuleFiles(p, files)[0].action, 'kept')
      assert.equal(readFileSync(own, 'utf8'), 'my own rules\n')
      assert.equal(writeRuleFiles(p, files, { force: true })[0].action, 'update')
      assert.ok(readFileSync(own, 'utf8').includes(MARKER))
      const json = JSON.parse(
        cli(['rules', '--write', '--agents', 'claude', '--tech', 'go', '--project', p, '--json']).stdout
      )
      assert.deepEqual(json, [{ agent: 'claude', tech: 'go', rel: '.claude/rules/agent-skills-go.md', action: 'same' }])
      assert.notEqual(cli(['rules', '--write', '--project', p]).code, 0)
    } finally {
      box.cleanup()
    }
  })
})
