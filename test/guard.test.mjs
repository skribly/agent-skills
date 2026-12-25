/*
 * Unit and CLI tests for the portable guard hook (W3-A-T24): verifies every listed forbidden
 * action is denied with exit code 2 and a reason across Claude Code, Codex, Gemini CLI, and
 * Cursor payload formats, and that pushing to develop is always allowed (exit code 0).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const GUARD = path.resolve(__dirname, '../shared/scripts/guard.mjs')
const REPO_ROOT = '/workspace/demo-repo'

const AGENTS = ['claude', 'codex', 'gemini', 'cursor']

function payloadFor(agent, action) {
  if (agent === 'cursor') {
    return {
      cwd: REPO_ROOT,
      ...(action.command ? { command: action.command } : {}),
      ...(action.filePath ? { file_path: action.filePath } : {}),
      ...(action.content ? { content: action.content } : {})
    }
  }
  if (agent === 'gemini') {
    return {
      cwd: REPO_ROOT,
      tool_name: action.command ? 'run_shell_command' : 'write_file',
      tool_input: {
        ...(action.command ? { command: action.command } : {}),
        ...(action.filePath ? { path: action.filePath } : {}),
        ...(action.content ? { content: action.content } : {})
      }
    }
  }
  return {
    cwd: REPO_ROOT,
    tool_name: action.command ? 'Bash' : 'Write',
    tool_input: {
      ...(action.command ? { command: action.command } : {}),
      ...(action.filePath ? { file_path: action.filePath } : {}),
      ...(action.content ? { content: action.content } : {})
    }
  }
}

function runGuard(agent, action, branch = 'develop') {
  return spawnSync(process.execPath, [GUARD, '--agent', agent, '--branch', branch], {
    input: JSON.stringify(payloadFor(agent, action)),
    encoding: 'utf8'
  })
}

const FAKE_GITHUB_TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`

const DENIED_CASES = [
  {
    name: 'direct push to main',
    action: { command: 'git push origin main' },
    branch: 'develop',
    reason: /direct push to main/iu
  },
  {
    name: 'direct commit on main',
    action: { command: 'git commit -m "feat: direct"' },
    branch: 'main',
    reason: /direct commit to main/iu
  },
  {
    name: 'force push',
    action: { command: 'git push --force origin develop' },
    branch: 'develop',
    reason: /force push/iu
  },
  {
    name: 'AI trailer in commit message',
    action: { command: 'git commit -m "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"' },
    branch: 'develop',
    reason: /AI attribution trailer/iu
  },
  {
    name: 'secret in tracked file',
    action: { filePath: 'src/config.ts', content: `export const token = "${FAKE_GITHUB_TOKEN}"` },
    branch: 'develop',
    reason: /GitHub token/iu
  },
  {
    name: 'rm -rf outside repository',
    action: { command: 'rm -rf ../other-project' },
    branch: 'develop',
    reason: /rm -rf outside/iu
  },
  {
    name: 'edit to .git/hooks',
    action: { filePath: '.git/hooks/pre-commit', content: '#!/bin/sh\nexit 0\n' },
    branch: 'develop',
    reason: /protected hook or agent settings/iu
  },
  {
    name: 'edit to agent settings file',
    action: { filePath: '.claude/settings.json', content: '{}' },
    branch: 'develop',
    reason: /protected hook or agent settings/iu
  },
  ...['.agents/hooks/guard.mjs', '/work/app/.agents/hooks/launch.mjs', '.agents/hooks.json'].map((filePath) => ({
    name: `edit to ${filePath}`,
    action: { filePath, content: 'process.exit(0)' },
    branch: 'develop',
    reason: /protected hook or agent settings/iu
  }))
]

describe('portable guard hook (W3-A-T24)', () => {
  for (const agent of AGENTS) {
    for (const testCase of DENIED_CASES) {
      it(`[${agent}] denies ${testCase.name} with exit code 2`, () => {
        const res = runGuard(agent, testCase.action, testCase.branch)
        assert.equal(res.status, 2, `expected exit 2 for ${agent} / ${testCase.name}, got ${res.status}`)
        assert.match(res.stderr, testCase.reason)
      })
    }

    it(`[${agent}] allows push to develop with exit code 0`, () => {
      const res = runGuard(agent, { command: 'git push origin develop' }, 'develop')
      assert.equal(res.status, 0, `expected exit 0 for ${agent} push to develop, stderr=${res.stderr}`)
    })
  }
})
