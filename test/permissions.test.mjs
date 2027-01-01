/*
 * Tests `agent-skills permissions`: the read-only allow lists generated from .skribly/project.json for Claude Code,
 * Codex, Gemini CLI and OpenCode, the refusal of commands that write, push, delete or reach the network, merging with
 * the person's own entries, and --dry-run.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { codexRules, plan, safeCommand } from '../cli/lib/permissions.mjs'
import { cli, sandbox } from './helpers.mjs'

const FORBIDDEN = ['push', 'rm ', 'curl', 'wget', '--fix', '--write', 'install', 'publish', 'deploy', 'sudo']

function profile(box, commands) {
  mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
  writeFileSync(path.join(box.project, '.skribly', 'project.json'), JSON.stringify({ commands }))
}

describe('permissions', () => {
  it('accepts plain read-only commands and refuses writes, pushes, deletes and shell operators', () => {
    assert.deepEqual(safeCommand('npm test').argv, ['npm', 'test'])
    assert.deepEqual(safeCommand('npx tsc --noEmit').error !== undefined, true)
    for (const bad of [
      'eslint . --fix',
      'prettier --write .',
      'npm test && git push',
      'vitest -u',
      'curl x',
      'rm -rf dist',
      'npm test > out.txt',
      'npm run $X'
    ])
      assert.ok(safeCommand(bad).error, bad)
    const { commands, skipped } = plan({
      commands: { test: 'npm test', lint: 'eslint . --fix', typecheck: 'tsc --noEmit', build: 'npm run build' }
    })
    assert.deepEqual(
      commands.map((c) => c.argv.join(' ')),
      ['git status', 'git diff', 'git log', 'grep', 'npm test', 'tsc --noEmit']
    )
    assert.equal(skipped.length, 1)
    assert.match(skipped[0], /^lint/)
  })

  it('writes every agent format, keeps the person entries and never allows a write', () => {
    const box = sandbox()
    try {
      profile(box, { test: 'npm test', lint: 'npm run lint', typecheck: 'npm run typecheck', format: 'npm run format' })
      mkdirSync(path.join(box.project, '.claude'))
      writeFileSync(
        path.join(box.project, '.claude', 'settings.json'),
        JSON.stringify({ permissions: { allow: ['Read'], deny: ['Bash(git push:*)'] } })
      )
      writeFileSync(path.join(box.project, 'opencode.json'), JSON.stringify({ permission: { bash: 'ask' } }))
      const dry = cli(['permissions', '--project', box.project, '--dry-run'], { env: box.env })
      assert.equal(dry.code, 0, dry.stderr)
      assert.match(dry.stdout, /would add/)
      assert.equal(existsSync(path.join(box.project, '.codex')), false)
      const r = cli(['permissions', '--project', box.project], { env: box.env })
      assert.equal(r.code, 0, r.stderr)
      const claude = JSON.parse(readFileSync(path.join(box.project, '.claude', 'settings.json'), 'utf8'))
      assert.deepEqual(claude.permissions.deny, [
        'Read(*.env)',
        'Read(.env.*)',
        'Read(*.pem)',
        'Read(*.key)',
        'Read(*.p12)',
        'Read(*.pfx)',
        'Read(id_rsa)',
        'Read(id_ed25519)',
        'Read(id_ecdsa)',
        'Read(!.env.example)',
        'Read(!.env.sample)',
        'Read(!.env.template)',
        'Bash(git push:*)'
      ])
      assert.deepEqual(claude.permissions.allow, [
        'Read',
        'Bash(git status:*)',
        'Bash(git diff:*)',
        'Bash(git log:*)',
        'Bash(grep:*)',
        'Bash(npm test)',
        'Bash(npm run lint)',
        'Bash(npm run typecheck)'
      ])
      const rules = readFileSync(path.join(box.project, '.codex', 'rules', 'agent-skills.rules'), 'utf8')
      assert.equal((rules.match(/^prefix_rule\($/gm) || []).length, 7)
      assert.match(rules, /pattern = \["git", "status"\],\n {4}decision = "allow",/)
      assert.equal((rules.match(/^#/gm) || []).length, 2)
      const gemini = JSON.parse(readFileSync(path.join(box.project, '.gemini', 'settings.json'), 'utf8'))
      assert.ok(gemini.tools.allowed.includes('run_shell_command(git diff)'))
      assert.ok(gemini.tools.allowed.includes('run_shell_command(git grep)'))
      assert.equal(gemini.tools.allowed.includes('run_shell_command(grep)'), false)
      assert.match(rules, /pattern = \["git", "grep"\]/)
      assert.match(r.stdout, /claude +reading \.env files and private keys is denied: 12 rules added/)
      assert.match(r.stdout, /codex +has no deny rule for files here/)
      assert.match(r.stdout, /gemini +has no deny rule for files here/)
      const opencode = JSON.parse(readFileSync(path.join(box.project, 'opencode.json'), 'utf8'))
      assert.equal(opencode.permission.bash['*'], 'ask')
      assert.equal(opencode.permission.bash['git log *'], 'allow')
      assert.equal(opencode.permission.bash['npm test'], 'allow')
      assert.equal(opencode.permission.bash['grep *.env*'], 'deny')
      assert.ok(
        Object.keys(opencode.permission.bash).indexOf('grep *.env*') >
          Object.keys(opencode.permission.bash).indexOf('grep *')
      )
      assert.equal(opencode.permission.read['*.env'], 'deny')
      assert.equal(Object.values(opencode.permission.read).includes('allow'), false)
      const all = JSON.stringify([claude.permissions.allow, gemini.tools.allowed, opencode.permission.bash]) + rules
      for (const word of FORBIDDEN) assert.equal(all.includes(word), false, word)
      assert.equal(all.includes('format'), false)
      const again = cli(['permissions', '--project', box.project], { env: box.env })
      assert.match(again.stdout, /claude +\.claude\/settings\.json: up to date/)
      assert.match(again.stdout, /claude +reading .+ is denied: up to date/)
      assert.deepEqual(
        JSON.parse(readFileSync(path.join(box.project, '.claude', 'settings.json'), 'utf8')).permissions,
        claude.permissions
      )
      const polish = cli(['permissions', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(polish.stdout, /codex +nie ma tu reguły/)
    } finally {
      box.cleanup()
    }
  })

  it('needs a profile and refuses an unknown agent', () => {
    const box = sandbox()
    try {
      assert.match(
        cli(['permissions', '--project', box.project], { env: box.env }).stderr,
        /no \.skribly\/project\.json/
      )
      profile(box, {})
      assert.match(
        cli(['permissions', '--project', box.project, '--agents', 'cursor'], { env: box.env }).stderr,
        /no allow-list file/
      )
      assert.match(codexRules(plan({}).commands), /^# Generated by agent-skills/)
    } finally {
      box.cleanup()
    }
  })
})
