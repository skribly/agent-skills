/*
 * Unit and CLI tests for the portable guard hook (W3-A-T24): verifies every listed forbidden
 * action is denied with exit code 2 and a reason across Claude Code, Codex, Gemini CLI, and
 * Cursor payload formats, and that pushing to develop is always allowed (exit code 0).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateGuard } from '../shared/scripts/guard.mjs'
import { sandbox } from './helpers.mjs'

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

const PROTECTED = [
  '.agents/hooks/guard.mjs',
  '.agents/hooks.json',
  '.git/hooks/pre-commit',
  '.claude/settings.json',
  '.codex/hooks.json',
  '.gemini/settings.json',
  '.cursor/mcp.json',
  '.mcp.json'
]
const refused = (toolInput, cwd = REPO_ROOT) => !evaluateGuard({ cwd, tool_input: toolInput }, { agent: 'codex' }).allow
const patchOf = (...headers) => ['*** Begin Patch', ...headers, '@@', '+x', '*** End Patch'].join('\n')

describe('protected paths of the portable guard', () => {
  for (const file of PROTECTED) {
    const [dir, name] = [path.posix.dirname(file), path.posix.basename(file)]

    it(`refuses the usual ways to write ${file}`, () => {
      for (const command of [
        `echo x > ${file}`,
        `echo x >>${file} 2>&1`,
        `npm test && printf x | tee -a ${file}`,
        `cp /tmp/x ${file} && ls`,
        `cp /tmp/${name} ${dir}/`,
        `mv ${file} /tmp/old`,
        `mv /tmp/x "${file}"`,
        `rm -f "${file}"; ls`,
        `sudo rm ./${file}`,
        `sed -i '' 's/a/b/' ${file}`,
        `git rm ${file}`,
        `chmod -x ${file}`,
        `bash -c 'rm ${file}'`,
        `cd ${dir} && rm ${name}`,
        `X=$(rm ${file})`,
        `dd if=/dev/null of=${file}`,
        `apply_patch <<'EOF'\n${patchOf(`*** Update File: ${file}`)}\nEOF`
      ])
        assert.ok(refused({ command }), command)
      for (const header of ['Add File', 'Update File', 'Delete File', 'Move to']) {
        assert.ok(refused({ command: patchOf('*** Update File: a.js', `*** ${header}: ${file}`) }), header)
        assert.ok(refused({ patch: patchOf(`*** ${header}: ${REPO_ROOT}/${file}`) }), header)
      }
    })

    it(`knows other spellings of ${file} and lets it be read`, () => {
      const spellings = [
        file.toUpperCase(),
        `src/../${file}`,
        `.//./${file.replace('/', '//')}`,
        `${REPO_ROOT}/${file}`
      ]
      for (const spelled of spellings) assert.ok(refused({ file_path: spelled }), spelled)
      for (const command of [
        `cat ${file}`,
        `git diff -- ${file}`,
        `grep -n x ${file} > /tmp/found`,
        `cp ${file} /tmp/copy`
      ])
        assert.ok(!refused({ command }), command)
    })
  }

  it('refuses to remove or move a folder that holds them', () => {
    for (const dir of ['.agents', '.git', '.codex', '.claude', '.gemini', '.cursor', '.agents/hooks'])
      for (const command of [`rm -r ${dir}`, `rm -r ${dir}/`, `rm ${dir}/*`, `mv ${dir} old`, `git mv ${dir} old`])
        assert.ok(refused({ command }), command)
    assert.ok(refused({ command: 'cp -r /tmp/hooks .agents' }))
  })

  it('leaves ordinary work alone', () => {
    for (const command of [
      'node .agents/hooks/guard.mjs --agent codex',
      'rm -r .agents/skills/old',
      'cp SKILL.md .agents/skills/new/',
      'mkdir -p .claude/agents && touch .claude/agents/reviewer.md',
      'echo "see .codex/hooks.json" > notes.md',
      'git commit -m "docs: rm .agents/hooks/x > .mcp.json"',
      "cat > notes.md <<'EOF'\nrm -r .agents\nEOF",
      'sed -n 1,20p .codex/hooks.json',
      'rm hooks.json settings.json',
      'npm test 2>&1 | tail -5'
    ])
      assert.ok(!refused({ command }), command)
    for (const file of ['src/hooks/a.js', '.agents/hooks-notes.md', '.codex/prompts/a.md', '.github/hooks/a.json'])
      assert.ok(!refused({ file_path: file }), file)
    assert.ok(!refused({ file_path: 'notes.md', content: 'Write it so:\n*** Update File: .mcp.json' }))
  })

  it('follows a symlink in a parent folder', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, '.agents', 'hooks'), { recursive: true })
      symlinkSync(path.join(box.project, '.agents'), path.join(box.project, 'link'), 'junction')
      for (const file of ['link/hooks/new.mjs', 'link/hooks.json'])
        assert.ok(refused({ file_path: file }, box.project), file)
      assert.ok(refused({ command: 'echo x > link/hooks/guard.mjs' }, box.project))
      assert.ok(!refused({ file_path: 'link/skills/a.md' }, box.project))
    } finally {
      box.cleanup()
    }
  })

  it('reads a long command quickly', () => {
    const started = performance.now()
    for (const part of ['<<A ', '"\\', '> ', 'tee a;', '\\ ', '*** Add File: '])
      refused({ command: part.repeat(Math.floor(65_000 / part.length)) })
    assert.ok(performance.now() - started < 5000)
  })
})
