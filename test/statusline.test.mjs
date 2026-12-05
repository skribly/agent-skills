/*
 * Tests `agent-skills statusline`: the line from Claude Code's status JSON, from a Claude transcript and from a Codex
 * session file, the task found by branch in .tasks/, and `statusline install` writing the user settings.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { shortTokens, statusLine } from '../cli/lib/statusline.mjs'
import { CLI, git, initRepo, sandbox } from './helpers.mjs'

function repo(box) {
  initRepo(box.project, box.env)
  writeFileSync(path.join(box.project, 'a.txt'), 'a\n')
  git(['add', 'a.txt'], { cwd: box.project, env: box.env })
  git(['commit', '-qm', 'init'], { cwd: box.project, env: box.env })
  git(['switch', '-qc', 'feat/cart'], { cwd: box.project, env: box.env })
  mkdirSync(path.join(box.project, '.tasks', '482'), { recursive: true })
  writeFileSync(
    path.join(box.project, '.tasks', '482', 'STATE.md'),
    '---\ntask: 482\nbranch: feat/cart\nstatus: in-progress\n---\n'
  )
  mkdirSync(path.join(box.project, '.tasks', '17'), { recursive: true })
  writeFileSync(path.join(box.project, '.tasks', '17', 'STATE.md'), '---\ntask: 17\nbranch: fix/other\n---\n')
}

describe('statusline', () => {
  it('formats tokens briefly', () => {
    assert.equal(shortTokens(0), '')
    assert.equal(shortTokens(950), '950 tok')
    assert.equal(shortTokens(48_200), '48k tok')
    assert.equal(shortTokens(1_250_000), '1.3M tok')
  })

  it('prints agent, model, branch, task and tokens from Claude Code input on stdin', () => {
    const box = sandbox()
    try {
      repo(box)
      const input = {
        session_id: 's1',
        model: { id: 'claude-x', display_name: 'Model X' },
        workspace: { current_dir: box.project },
        context_window: { total_input_tokens: 40_000, total_output_tokens: 2_000, used_percentage: 21 }
      }
      const r = spawnSync(process.execPath, [CLI, 'statusline', '--agent', 'claude'], {
        env: box.env,
        cwd: box.project,
        input: JSON.stringify(input),
        encoding: 'utf8'
      })
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.stdout.trim(), 'claude · Model X · feat/cart · task 482 · 42k tok (21%)')
      assert.equal(r.stdout.trim().split('\n').length, 1)
    } finally {
      box.cleanup()
    }
  })

  it('reads the last usage of a Claude transcript when the input has no token counts', () => {
    const box = sandbox()
    try {
      repo(box)
      const transcript = path.join(box.dir, 'session.jsonl')
      const usage = {
        input_tokens: 10,
        cache_read_input_tokens: 30_000,
        cache_creation_input_tokens: 990,
        output_tokens: 500
      }
      writeFileSync(
        transcript,
        [
          JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 5, output_tokens: 5 } } }),
          JSON.stringify({ type: 'assistant', message: { usage } }),
          JSON.stringify({ type: 'user', message: { content: 'x' } })
        ].join('\n')
      )
      const line = statusLine({
        input: { model: { display_name: 'M' }, cwd: box.project, transcript_path: transcript }
      })
      assert.equal(line, 'claude · M · feat/cart · task 482 · 32k tok')
    } finally {
      box.cleanup()
    }
  })

  it('reads Codex tokens from the newest session of this folder', () => {
    const box = sandbox()
    try {
      repo(box)
      const day = path.join(box.home, '.codex', 'sessions', '2026', '11', '19')
      mkdirSync(day, { recursive: true })
      const meta = (cwd) => JSON.stringify({ type: 'session_meta', payload: { cwd } })
      const count = (n) =>
        JSON.stringify({
          type: 'event_msg',
          payload: { type: 'token_count', info: { total_token_usage: { total_tokens: n } } }
        })
      writeFileSync(path.join(day, 'rollout-a.jsonl'), [meta(box.project), count(1000), count(12_345)].join('\n'))
      writeFileSync(
        path.join(day, 'rollout-b.jsonl'),
        [meta(path.join(box.dir, 'elsewhere')), count(999_999)].join('\n')
      )
      const line = statusLine({ agent: 'codex', model: 'gpt-x', cwd: box.project, env: box.env })
      assert.equal(line, 'codex · gpt-x · feat/cart · task 482 · 12k tok')
      const plain = statusLine({ agent: 'gemini', cwd: box.dir, env: box.env })
      assert.equal(plain, 'gemini')
    } finally {
      box.cleanup()
    }
  })

  it('install sets the Claude Code statusLine and keeps one it did not write', () => {
    const box = sandbox()
    try {
      const run = (...args) =>
        spawnSync(process.execPath, [CLI, 'statusline', 'install', ...args], { env: box.env, encoding: 'utf8' })
      const settings = path.join(box.home, '.claude', 'settings.json')
      assert.equal(run().status, 0)
      const data = JSON.parse(readFileSync(settings, 'utf8'))
      assert.equal(data.statusLine.type, 'command')
      assert.match(data.statusLine.command, /statusline --agent claude$/)
      writeFileSync(settings, JSON.stringify({ statusLine: { type: 'command', command: 'my-line' } }))
      assert.match(run().stdout, /kept/)
      assert.equal(JSON.parse(readFileSync(settings, 'utf8')).statusLine.command, 'my-line')
      run('--force')
      assert.match(JSON.parse(readFileSync(settings, 'utf8')).statusLine.command, /statusline/)
    } finally {
      box.cleanup()
    }
  })
})
