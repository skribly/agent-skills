/*
 * Tests the test guard (shared/scripts/test-guard.mjs) and its wiring (`hooks install --test-guard` in
 * cli/lib/agent-guard.mjs). Every case of test/fixtures/test-guard/cases.json (an edit, a multi edit, a whole-file
 * write, a shell command or an apply_patch body against the fixture tests) runs through the installed hook in the input
 * format of each wired agent that can send it (Claude Code as a process, the others through the installed copy's
 * main()): the blocked cases must stop with the reason in that agent's answer, the allowed ones must pass silently.
 * Also covered: the entries each agent gets, living beside the delete guard (install, reinstall and uninstall leave the
 * other guard alone), status and doctor naming where the guard runs and where it cannot, fail closed on unreadable
 * input and on folders too big or unreadable to check, every patch of a tool input, shell backslashes, and Copilot or
 * Devin running the Claude entry.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, it } from 'node:test'
import {
  installGuard,
  installTestGuard,
  TEST_GUARD_UNSUPPORTED,
  TEST_WIRING,
  testGuardStatus,
  uninstallGuard,
  uninstallTestGuard
} from '../cli/lib/agent-guard.mjs'
import { judgeChange, judgeInput, main, split } from '../shared/scripts/test-guard.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const FIXTURES = path.join(REPO, 'test', 'fixtures', 'test-guard')
const CASES = JSON.parse(readFileSync(path.join(FIXTURES, 'cases.json'), 'utf8'))
const AGENTS = ['claude', 'codex', 'gemini', 'copilot']

function project() {
  const box = sandbox()
  const place = (name, rel) => {
    mkdirSync(path.dirname(path.join(box.project, rel)), { recursive: true })
    copyFileSync(path.join(FIXTURES, name), path.join(box.project, rel))
  }
  place('cart.test.js', 'test/cart.test.js')
  place('test_cart.py', 'tests/test_cart.py')
  place('cart.js', 'src/cart.js')
  place('cart.test.js.snap', 'test/__snapshots__/cart.test.js.snap')
  place('notes.md', 'docs/spec/notes.md')
  place('out.txt', 'test/tmp/out.txt')
  place('cart.js', 'test/util.js')
  mkdirSync(path.join(box.project, 'lib'))
  mkdirSync(path.join(box.project, 'node_modules', 'jest', 'test'), { recursive: true })
  return box
}

const abs = (box, file) => path.join(box.project, file)
const edits = (c, oldKey, newKey) => c.edits.map((e) => ({ [oldKey]: e.old, [newKey]: e.new }))

const INPUTS = {
  claude: (c, box) => {
    const base = {
      session_id: 's1',
      transcript_path: '/tmp/t.jsonl',
      cwd: path.join(box.project, c.cwd ?? ''),
      hook_event_name: 'PreToolUse'
    }
    if (c.kind === 'edit')
      return {
        ...base,
        tool_name: 'Edit',
        tool_input: { file_path: abs(box, c.file), old_string: c.old, new_string: c.new }
      }
    if (c.kind === 'multiedit')
      return {
        ...base,
        tool_name: 'MultiEdit',
        tool_input: { file_path: abs(box, c.file), edits: edits(c, 'old_string', 'new_string') }
      }
    if (c.kind === 'write')
      return { ...base, tool_name: 'Write', tool_input: { file_path: abs(box, c.file), content: c.content } }
    if (c.kind === 'shell') return { ...base, tool_name: 'Bash', tool_input: { command: c.command } }
    return null
  },
  codex: (c, box) => {
    const base = { session_id: 's1', cwd: box.project, hook_event_name: 'PreToolUse', model: 'gpt' }
    if (c.kind === 'shell') return { ...base, tool_name: 'Bash', tool_input: { command: c.command } }
    if (c.kind === 'patch') return { ...base, tool_name: 'apply_patch', tool_input: { command: c.patch } }
    return null
  },
  gemini: (c, box) => {
    const base = { session_id: 's1', cwd: box.project, hook_event_name: 'BeforeTool' }
    if (c.kind === 'edit')
      return {
        ...base,
        tool_name: 'replace',
        tool_input: { file_path: abs(box, c.file), old_string: c.old, new_string: c.new }
      }
    if (c.kind === 'write')
      return { ...base, tool_name: 'write_file', tool_input: { file_path: c.file, content: c.content } }
    if (c.kind === 'shell') return { ...base, tool_name: 'run_shell_command', tool_input: { command: c.command } }
    return null
  },
  copilot: (c, box) => {
    const base = { timestamp: 1767225600000, cwd: box.project }
    const args = (toolName, value) => ({ ...base, toolName, toolArgs: JSON.stringify(value) })
    if (c.kind === 'edit') return args('edit', { path: c.file, old_str: c.old, new_str: c.new })
    if (c.kind === 'write') return args('create', { path: abs(box, c.file), file_text: c.content })
    if (c.kind === 'shell') return args('bash', { command: c.command })
    return null
  }
}

const PROJECT_VARS = ['CLAUDE_PROJECT_DIR', 'GEMINI_PROJECT_DIR', 'DEVIN_PROJECT_DIR']

function runHook(box, agent, input, given = box.env) {
  const env = { ...given }
  for (const key of PROJECT_VARS) delete env[key]
  const r = spawnSync(process.execPath, [abs(box, '.agents/hooks/test-guard.mjs'), '--agent', agent], {
    cwd: box.project,
    env,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8'
  })
  return { code: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() }
}

async function loadHook(box) {
  const hook = await import(pathToFileURL(abs(box, '.agents/hooks/test-guard.mjs')).href)
  const env = { ...box.env }
  for (const key of PROJECT_VARS) delete env[key]
  return (agent, input) =>
    hook.main(['--agent', agent], { stdin: () => JSON.stringify(input), env, root: box.project, cwd: box.project })
}

function reasonOf(agent, r) {
  if (agent === 'claude') {
    assert.equal(r.code, 0)
    const out = JSON.parse(r.stdout).hookSpecificOutput
    assert.equal(out.permissionDecision, 'ask')
    return out.permissionDecisionReason
  }
  if (agent === 'copilot') {
    assert.equal(r.code, 0)
    const out = JSON.parse(r.stdout)
    assert.equal(out.permissionDecision, 'ask')
    return out.permissionDecisionReason
  }
  if (agent === 'devin') {
    assert.equal(r.code, 2)
    assert.equal(JSON.parse(r.stdout).decision, 'block')
    return r.stderr
  }
  assert.equal(r.code, 2)
  return r.stderr
}

describe('test guard per agent, from the fixtures', () => {
  it('stops every blocked case in each agent that can send it, with the reason', async () => {
    const box = project()
    try {
      installTestGuard(box.project, { agents: AGENTS })
      const inProcess = await loadHook(box)
      let runs = 0
      for (const c of CASES.blocked) {
        let seen = 0
        for (const agent of AGENTS) {
          const input = INPUTS[agent](c, box)
          if (!input) continue
          seen++
          runs++
          const reason = reasonOf(agent, agent === 'claude' ? runHook(box, agent, input) : inProcess(agent, input))
          assert.match(reason, /^agent-skills test guard: /, `${agent}: ${c.name}`)
          assert.ok(reason.includes(c.reason), `${agent}: ${c.name}: ${reason}`)
          assert.match(reason, /ask the person/)
        }
        assert.ok(seen > 0, `no agent sends ${c.name}`)
      }
      assert.ok(runs >= CASES.blocked.length * 2)
      for (const c of CASES.blocked) assert.ok(existsSync(abs(box, c.file ?? 'test/cart.test.js')), 'nothing ran')
    } finally {
      box.cleanup()
    }
  })

  it('lets every allowed case through silently', async () => {
    const box = project()
    try {
      installTestGuard(box.project, { agents: AGENTS })
      const inProcess = await loadHook(box)
      for (const c of CASES.allowed)
        for (const agent of AGENTS) {
          const input = INPUTS[agent](c, box)
          if (!input) continue
          const r = agent === 'claude' ? runHook(box, agent, input) : inProcess(agent, input)
          assert.deepEqual(r, { code: 0, stdout: '', stderr: '' }, `${agent}: ${c.name}`)
        }
    } finally {
      box.cleanup()
    }
  })

  it('reads an apply_patch body inside a shell command', () => {
    const box = project()
    try {
      installTestGuard(box.project, { agents: ['codex'] })
      const patch = CASES.blocked.find((c) => c.kind === 'patch').patch
      const command = `apply_patch <<'EOF'\n${patch}\nEOF`
      const r = runHook(box, 'codex', { tool_name: 'Bash', tool_input: { command }, cwd: box.project })
      assert.match(reasonOf('codex', r), /removes an assertion/)
    } finally {
      box.cleanup()
    }
  })
})

describe('test guard rules', () => {
  it('compares assertions, matchers, skips and timeouts', () => {
    assert.equal(judgeChange('expect(a).toBe(1)', 'expect(a).toBe(2)'), null)
    assert.match(judgeChange('assert.strictEqual(a, 1)', 'assert.ok(a)'), /weakens/)
    assert.match(judgeChange('t.Errorf("x")', ''), /removes an assertion/)
    assert.match(judgeChange('func TestA(t *testing.T) {', 'func TestA(t *testing.T) {\n\tt.Skip("later")'), /t\.Skip/)
    assert.match(judgeChange('jest.setTimeout(5000)', 'jest.setTimeout(20000)'), /raises a timeout to 20000/)
    assert.equal(judgeChange("it('a', () => {})", "it('a', { timeout: 3000 }, () => {})"), null)
    assert.equal(judgeChange('', "it('new', () => {\n  expect(x).toBeTruthy()\n})"), null)
  })

  it('answers --check for a shell command', () => {
    const box = project()
    try {
      const out = main(['--check', 'npx jest -u', '--cwd', box.project])
      assert.equal(out.code, 2)
      assert.match(out.stderr, /updates snapshots \(-u\)/)
      assert.equal(main(['--check', 'npx jest', '--cwd', box.project]).code, 0)
    } finally {
      box.cleanup()
    }
  })
})

describe('test guard closes the bypasses of the security review', () => {
  it('judges every patch of a tool input', () => {
    const box = project()
    try {
      const safe = '*** Begin Patch\n*** Add File: src/extra.js\n+export const extra = 1\n*** End Patch'
      const bad = CASES.blocked.find((c) => c.name === 'patches an assertion away').patch
      const input = { tool_name: 'apply_patch', tool_input: { first: safe, more: [safe, { patch: bad }] } }
      assert.match(judgeInput(input, { cwd: box.project, root: box.project }), /removes an assertion/)
    } finally {
      box.cleanup()
    }
  })

  it('asks when a folder holds too many files or cannot be read', () => {
    const box = project()
    try {
      const options = { cwd: box.project, root: box.project }
      const remove = { tool_name: 'Bash', tool_input: { command: 'rm -rf src' } }
      assert.equal(judgeInput(remove, options), null)
      assert.match(judgeInput(remove, { ...options, maxEntries: 0 }), /cannot check \(too many files to check\)/)
      if (process.platform !== 'win32' && process.getuid?.() !== 0) {
        const locked = path.join(box.project, 'src', 'locked')
        mkdirSync(locked)
        chmodSync(locked, 0o000)
        try {
          assert.match(judgeInput(remove, options), /a folder the guard cannot read/)
        } finally {
          chmodSync(locked, 0o755)
        }
      }
    } finally {
      box.cleanup()
    }
  })

  it('reads backslashes the way the shell does', () => {
    assert.deepEqual(split('rm a\\.b "c\\.d" \'e\\f\' "g\\"h"'), [['rm', 'a.b', 'c\\.d', 'e\\f', 'g"h']])
  })
})

describe('test guard fails closed', () => {
  it('asks on unreadable input and on an edit without a file, and ignores other tools', () => {
    const box = project()
    try {
      installTestGuard(box.project, { agents: ['claude', 'codex'] })
      for (const bad of ['', 'not json', '[]', 'null'])
        assert.match(reasonOf('claude', runHook(box, 'claude', bad)), /hook input could not be read/)
      assert.match(reasonOf('codex', runHook(box, 'codex', '{')), /hook input could not be read/)
      const noFile = { transcript_path: '/t', tool_name: 'Edit', tool_input: { old_string: 'a', new_string: 'b' } }
      assert.match(reasonOf('claude', runHook(box, 'claude', noFile)), /names no file/)
      const noCommand = { transcript_path: '/t', tool_name: 'Bash', tool_input: {} }
      assert.match(reasonOf('claude', runHook(box, 'claude', noCommand)), /shell command could not be read/)
      const read = {
        transcript_path: '/t',
        tool_name: 'Read',
        tool_input: { file_path: abs(box, 'test/cart.test.js') }
      }
      assert.deepEqual(runHook(box, 'claude', read), { code: 0, stdout: '', stderr: '' })
    } finally {
      box.cleanup()
    }
  })

  it('answers in the format of Copilot or Devin when they run the Claude entry', () => {
    const box = project()
    try {
      installTestGuard(box.project, { agents: ['claude'] })
      const removal = CASES.blocked[0]
      const claude = INPUTS.claude(removal, box)
      const { transcript_path: _, ...asOther } = claude
      const copilot = runHook(box, 'claude', { ...asOther, timestamp: 1 })
      assert.match(reasonOf('copilot', copilot), /removes an assertion/)
      const devin = runHook(box, 'claude', { ...asOther, prompt_id: 'p1' })
      assert.match(reasonOf('devin', devin), /removes an assertion/)
      installTestGuard(box.project, { agents: ['copilot'] })
      assert.deepEqual(runHook(box, 'claude', { ...asOther, timestamp: 1 }), { code: 0, stdout: '', stderr: '' })
    } finally {
      box.cleanup()
    }
  })
})

describe('test guard wiring', () => {
  it('wires the default agents in their documented format and Copilot on request', () => {
    const box = project()
    try {
      const { lines } = installTestGuard(box.project)
      const text = lines.join('\n')
      assert.match(text, /copied \.agents\/hooks\/test-guard\.mjs/)
      assert.match(text, /apply_patch/)
      const read = (rel) => JSON.parse(readFileSync(abs(box, rel), 'utf8'))
      const claude = read('.claude/settings.json').hooks.PreToolUse
      assert.equal(claude.length, 1)
      assert.equal(claude[0].matcher, 'Edit|MultiEdit|Write|Bash|PowerShell')
      assert.equal(claude[0].hooks[0].onFailure, 'block')
      assert.match(
        claude[0].hooks[0].command,
        /^node "\$\{CLAUDE_PROJECT_DIR:-\.\}\/\.agents\/hooks\/test-guard\.mjs" --agent claude$/
      )
      assert.equal(read('.codex/hooks.json').hooks.PreToolUse[0].matcher, 'Bash|apply_patch')
      const gemini = read('.gemini/settings.json').hooks.BeforeTool[0]
      assert.equal(gemini.matcher, 'replace|write_file|run_shell_command')
      assert.equal(gemini.hooks[0].timeout, 15000, 'milliseconds')
      assert.equal(existsSync(abs(box, '.github/hooks/agent-skills-test-guard.json')), false)
      installTestGuard(box.project, { agents: ['copilot'] })
      const copilot = read('.github/hooks/agent-skills-test-guard.json')
      assert.equal(copilot.version, 1)
      assert.deepEqual(copilot.hooks.preToolUse[0], TEST_WIRING.copilot.entry)
      const again = installTestGuard(box.project).lines.join('\n')
      assert.match(again, /already wired claude/)
      assert.equal(read('.claude/settings.json').hooks.PreToolUse.length, 1, 'no second entry')
    } finally {
      box.cleanup()
    }
  })

  it('lives beside the delete guard: each uninstall leaves the other guard', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['claude', 'codex'] })
      installTestGuard(box.project, { agents: ['claude', 'codex'] })
      const read = (rel) => JSON.parse(readFileSync(abs(box, rel), 'utf8'))
      const commands = () =>
        read('.claude/settings.json')
          .hooks.PreToolUse.map((e) => e.hooks[0].command)
          .join('\n')
      assert.match(commands(), /delete-guard\.mjs/)
      assert.match(commands(), /test-guard\.mjs/)
      uninstallTestGuard(box.project)
      assert.match(commands(), /delete-guard\.mjs/)
      assert.doesNotMatch(commands(), /test-guard\.mjs/)
      assert.equal(existsSync(abs(box, '.agents/hooks/test-guard.mjs')), false)
      assert.ok(existsSync(abs(box, '.agents/hooks/delete-guard.mjs')))
      installTestGuard(box.project, { agents: ['claude', 'codex'] })
      uninstallGuard(box.project)
      assert.doesNotMatch(commands(), /delete-guard\.mjs/)
      assert.match(commands(), /test-guard\.mjs/)
      assert.ok(existsSync(abs(box, '.agents/hooks/test-guard.mjs')))
      uninstallTestGuard(box.project, { agents: ['claude'] })
      assert.ok(existsSync(abs(box, '.agents/hooks/test-guard.mjs')), 'codex still uses the copy')
      assert.match(uninstallTestGuard(box.project).lines.join('\n'), /removed \.agents\/hooks\/test-guard\.mjs/)
      assert.equal(existsSync(abs(box, '.claude/settings.json')), false, 'an emptied file is removed')
      assert.match(uninstallTestGuard(box.project).lines.join('\n'), /no agent-skills test guard found/)
    } finally {
      box.cleanup()
    }
  })

  it('reports where it is wired and where it cannot run, in status, hooks status and doctor', () => {
    const box = project()
    try {
      assert.match(testGuardStatus(box.project).line, /missing; wired for no agent/)
      const install = cli(['hooks', 'install', '--test-guard', '--project', box.project], { env: box.env })
      assert.equal(install.code, 0, install.out)
      const status = cli(['hooks', 'status', '--test-guard', '--project', box.project], { env: box.env })
      assert.match(
        status.stdout,
        /test guard \.agents\/hooks\/test-guard\.mjs: current; wired for claude, codex, gemini/
      )
      assert.match(status.stdout, new RegExp(`cannot run for ${TEST_GUARD_UNSUPPORTED.join(', ')}`))
      assert.match(cli(['hooks', 'status', '--project', box.project], { env: box.env }).stdout, /test guard/)
      const pl = cli(['hooks', 'status', '--test-guard', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(
        pl.stdout,
        /strażnik testów .*aktualny; podpięty dla: claude, codex, gemini; nie działa w: antigravity, opencode, cursor/
      )
      const doctor = cli(['doctor', '--project', box.project, '--json'], { env: box.env })
      const report = JSON.parse(doctor.stdout)
      assert.deepEqual(report.testGuard.wired, ['claude', 'codex', 'gemini'])
      assert.deepEqual(report.testGuard.cannot, TEST_GUARD_UNSUPPORTED)
      const text = cli(['doctor', '--project', box.project], { env: box.env }).stdout
      assert.match(
        text,
        /test guard \.agents\/hooks\/test-guard\.mjs: current; wired for claude, codex, gemini; cannot run for /
      )
      const bad = cli(['hooks', 'install', '--test-guard', '--agents', 'cursor', '--project', box.project], {
        env: box.env
      })
      assert.notEqual(bad.code, 0)
      assert.match(bad.out, /no hook support known for: cursor/)
    } finally {
      box.cleanup()
    }
  })
})
