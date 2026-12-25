/*
 * Tests the delete guard: the command analysis (what asks and what passes) and, per agent, the installed hook run the
 * way that agent runs it, with that agent's current documented input format (vendor pages read on 2026-11-19), in a
 * sandbox project with tracked files: the wiring of each agent's file, the answer when a command stops and when it
 * passes, fail closed on unreadable input, the OpenCode plugin against the checks of readV1Plugin in OpenCode 1.18.35
 * (packages/opencode/src/plugin/shared.ts, "detect" mode) and the V2 setup, the Cline script, and one outcome when
 * Copilot or Devin also run the Claude entry.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, it } from 'node:test'
import { guardWarnings, installGuard, uninstallGuard, WIRING } from '../cli/lib/agent-guard.mjs'
import { check, matcherCovers, ownEntryWired } from '../shared/scripts/delete-guard.mjs'
import { cli, git, initRepo, sandbox } from './helpers.mjs'

function project() {
  const box = sandbox()
  initRepo(box.project, box.env)
  mkdirSync(path.join(box.project, 'src'))
  mkdirSync(path.join(box.project, 'node_modules', 'pkg'), { recursive: true })
  for (let i = 0; i < 25; i++) writeFileSync(path.join(box.project, 'src', `f${i}.js`), `${i}\n`)
  writeFileSync(path.join(box.project, '.gitignore'), 'node_modules\ndist\n')
  git(['add', '-A'], { cwd: box.project, env: box.env })
  return box
}

const words = (line) => {
  const out = []
  let cur = ''
  let quoted = false
  for (const c of line) {
    if (c === '"') quoted = !quoted
    else if (c === ' ' && !quoted) {
      if (cur) out.push(cur)
      cur = ''
    } else cur += c
  }
  if (cur) out.push(cur)
  return out
}

const PROJECT_VARS = ['CLAUDE_PROJECT_DIR', 'GEMINI_PROJECT_DIR', 'DEVIN_PROJECT_DIR', 'AUGMENT_PROJECT_DIR']
const ALL = [
  'claude',
  'codex',
  'antigravity',
  'gemini',
  'opencode',
  'cursor',
  'copilot',
  'devin',
  'kiro',
  'augment',
  'cline'
]
const HOOK_AGENTS = ALL.filter((a) => a !== 'opencode' && a !== 'cline')

const PROJECT_DIR = {
  claude: 'CLAUDE_PROJECT_DIR',
  gemini: 'GEMINI_PROJECT_DIR',
  devin: 'DEVIN_PROJECT_DIR',
  augment: 'AUGMENT_PROJECT_DIR'
}

function expand(text, env) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '$') {
      out += text[i]
      continue
    }
    if (text[i + 1] === '{') {
      let depth = 1
      let j = i + 2
      while (j < text.length && depth) {
        if (text[j] === '{') depth++
        else if (text[j] === '}') depth--
        j++
      }
      const body = text.slice(i + 2, j - 1)
      const at = body.indexOf(':-')
      const name = at >= 0 ? body.slice(0, at) : body
      out += env[name] || (at >= 0 ? expand(body.slice(at + 2), env) : '')
      i = j - 1
      continue
    }
    let j = i + 1
    while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++
    out += env[text.slice(i + 1, j)] ?? ''
    i = j - 1
  }
  return out
}

function hookCommand(box, agent) {
  const w = WIRING[agent]
  const data = JSON.parse(readFileSync(path.join(box.project, w.file), 'utf8'))
  if (agent === 'kiro') return data.hooks[0].action.command
  if (agent === 'antigravity') return data['agent-skills-delete-guard'].PreToolUse[0].hooks[0].command
  const list = (w.shape === 'root' ? data : data.hooks)[w.event]
  const entry = list.find((e) => JSON.stringify(e).includes('delete-guard.mjs'))
  const hook = entry.hooks?.[0] ?? entry
  return (process.platform === 'win32' && hook.commandWindows) || (hook.command ?? hook.bash)
}

function runHook(box, agent, input, { as = agent, vars } = {}) {
  const env = { ...box.env }
  for (const key of PROJECT_VARS) delete env[key]
  Object.assign(env, vars ?? (PROJECT_DIR[as] ? { [PROJECT_DIR[as]]: box.project } : {}))
  const command = hookCommand(box, agent)
  const options = {
    cwd: box.project,
    env,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8'
  }
  const [node, script, ...args] = agent === 'codex' ? ['node'] : words(expand(command, env))
  assert.equal(node, 'node')
  const r = script
    ? spawnSync(process.execPath, [script, ...args], options)
    : spawnSync(command, { ...options, shell: true })
  return { code: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() }
}

const INPUTS = {
  claude: (command, cwd) => ({
    session_id: 's1',
    transcript_path: '/tmp/t.jsonl',
    cwd,
    permission_mode: 'default',
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    tool_use_id: 'u1'
  }),
  codex: (command, cwd) => ({
    session_id: 's1',
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_use_id: 'u1',
    tool_input: { command },
    cwd
  }),
  antigravity: (command, cwd) => ({
    toolCall: { name: 'run_command', args: { CommandLine: command, Cwd: cwd, WaitMsBeforeAsync: 5000 } },
    stepIdx: 19,
    conversationId: 'c1',
    workspacePaths: [cwd],
    modelName: 'gemini-3.6-flash-medium',
    lastUserInput: 'clean up'
  }),
  gemini: (command, cwd) => ({
    hook_event_name: 'BeforeTool',
    tool_name: 'run_shell_command',
    tool_input: { command },
    cwd
  }),
  cursor: (command, cwd) => ({
    command,
    cwd,
    sandbox: false,
    conversation_id: 'c1',
    generation_id: 'g1',
    hook_event_name: 'beforeShellExecution',
    workspace_roots: [cwd]
  }),
  copilot: (command, cwd) => ({
    sessionId: 's1',
    timestamp: 1718000000000,
    cwd,
    toolName: 'bash',
    toolArgs: { command }
  }),
  devin: (command) => ({
    hook_event_name: 'PreToolUse',
    tool_name: 'exec',
    tool_input: { command },
    session_id: 's1',
    prompt_id: 'p1'
  }),
  kiro: (command, cwd) => ({
    hook_event_name: 'PreToolUse',
    cwd,
    session_id: 's1',
    tool_name: 'execute_bash',
    tool_input: { command }
  }),
  augment: (command, cwd) => ({
    hook_event_name: 'PreToolUse',
    conversation_id: 'c1',
    workspace_roots: [cwd],
    cwd,
    tool_name: 'bash',
    tool_input: { command },
    is_mcp_tool: false
  }),
  cline: (command, cwd) => ({
    clineVersion: '3.36.0',
    hookName: 'PreToolUse',
    timestamp: '1718000000000',
    taskId: 't1',
    workspaceRoots: [cwd],
    userId: 'u1',
    preToolUse: { toolName: 'execute_command', parameters: { command, requires_approval: 'false' } }
  })
}

const OUTSIDE = 'rm -rf ../elsewhere'
const PASSES = 'git status && rm src/f1.js'

function assertStops(agent, r) {
  const out = r.stdout ? JSON.parse(r.stdout) : null
  if (agent === 'claude') {
    assert.equal(r.code, 0, agent)
    assert.equal(out.hookSpecificOutput.permissionDecision, 'ask', agent)
  } else if (agent === 'cursor') {
    assert.equal(r.code, 0, agent)
    assert.deepEqual(Object.keys(out).sort(), ['agent_message', 'permission', 'user_message'], 'snake_case only')
    assert.equal(out.permission, 'ask')
  } else if (agent === 'copilot') {
    assert.equal(r.code, 0, agent)
    assert.equal(out.permissionDecision, 'ask', agent)
    assert.ok(out.permissionDecisionReason, agent)
  } else if (agent === 'antigravity') {
    assert.equal(r.code, 0, agent)
    assert.equal(out.decision, 'ask', agent)
    assert.ok(out.reason, agent)
  } else if (agent === 'devin') {
    assert.equal(r.code, 2, agent)
    assert.equal(out.decision, 'block', agent)
    assert.ok(out.reason && r.stderr, agent)
  } else if (agent === 'cline') {
    assert.equal(r.code, 0, agent)
    assert.equal(out.cancel, true, agent)
    assert.ok(out.errorMessage, agent)
  } else {
    assert.equal(r.code, 2, agent)
    assert.equal(r.stdout, '', agent)
    assert.ok(r.stderr, agent)
  }
}

const PASS_ANSWER = {
  cursor: '{"permission":"allow"}',
  antigravity: '{"decision":"allow"}',
  cline: '{"cancel":false}'
}

describe('delete guard analysis', () => {
  it('asks for dangerous deletes and lets ordinary ones through', () => {
    const box = project()
    try {
      const at = { cwd: box.project, env: box.env }
      const asks = [
        'rm -rf ~',
        'rm -rf "$HOME"',
        'rm -rf /',
        'rm -rf ..',
        'rm -rf ../other',
        'rm -fr .git',
        'rm -r .git/objects',
        'rm -rf src',
        'rm src/*.js',
        'rm -rf *',
        'rm -rf "$TARGET"',
        'cd .. && rm -rf project',
        'bash -c "rm -rf /tmp/elsewhere"',
        'find / -name x -delete',
        'git clean -fdx',
        'git rm -r src',
        'ls | xargs rm -rf',
        'echo $(rm -rf ~)',
        'sudo rm -rf /var/x',
        `node -e "require('fs').rmSync('/x', { recursive: true })"`,
        'Remove-Item -Recurse -Force C:\\Users',
        'rd /s /q C:\\Windows'
      ]
      for (const command of asks) assert.ok(check(command, at), `asks: ${command}`)
      const passes = [
        'rm src/f1.js',
        'rm -rf node_modules',
        'rm -rf node_modules/*',
        'rm -rf dist 2>/dev/null',
        'rm -rf ./node_modules/.cache',
        'find node_modules -name "*.map" -delete',
        'git clean -n -fd',
        'git rm --cached -r src',
        'echo "rm -rf ~"',
        'grep -rf patterns.txt src',
        'npm test'
      ]
      for (const command of passes) assert.equal(check(command, at), null, `passes: ${command}`)
      assert.match(check('rm -rf src', at), /25 tracked files/)
      assert.match(check('rm -rf ~', at), /home folder/)
    } finally {
      box.cleanup()
    }
  })
})

describe('delete guard fails closed', () => {
  const at = (box, extra = {}) => ({ cwd: box.project, env: box.env, ...extra })
  const cases = {
    'an error during the analysis asks': [],
    'option prefixes and unknown options count as recursive and forced': [
      'rm --rec /tmp/x',
      'rm --recur --for /tmp/x',
      'rm --forc /tmp/x',
      'Remove-Item -Rec -Fo C:\\Users',
      'Remove-Item -forc C:\\Users',
      'rm --weird /tmp/x',
      'rm -Z /tmp/x'
    ],
    'a backslash outside quotes escapes any character': ['rm \\-rf ~', 'r\\m -rf ~', 'rm -r\\f /tmp/x'],
    '$\'..\' and $".." words are decoded or unknown': ["rm $'-rf' ~", "rm -rf $'/tmp'", 'rm -rf $"/tmp"'],
    'process substitution is analysed and a redirect skip ends with its segment': [
      'cat <(rm -rf ~)',
      'diff >(rm -rf /tmp/x) a',
      'echo x > ; rm -rf ~'
    ],
    'wrappers are looked through with their option values': [
      'sudo -u root rm -rf /etc',
      'sudo -g wheel -C 3 rm -rf /etc',
      'nice -n 5 rm -rf /etc',
      'timeout -k 5 -s KILL 10 rm -rf /etc',
      'env -i FOO=1 rm -rf /etc',
      'env -S "rm -rf /etc"',
      'ls | xargs -n 1 rm',
      'ls | xargs -I {} rm -rf {}',
      'ls | xargs -P 4 -L 1 rm -rf',
      'sudo -X strange rm -rf /etc'
    ],
    'shell clusters, eval flags and inline code that starts a process': [
      'bash -xc "rm -rf /tmp/x"',
      'sh -ec "rm -rf ~"',
      `node --eval="require('fs').rmSync('/x')"`,
      `node -pe "require('child_process').execSync('rm -rf /tmp/x')"`,
      `python3 -c "import os; os.system('rm -rf ~/x')"`,
      `python3 -c "import subprocess; subprocess.run(['rm', '-rf', '/'])"`,
      `ruby -e "system('rm -rf /tmp/x')"`
    ],
    'a cd to an unknown folder and git aliases on the command line are unknown': [
      'cd "$X" && rm -rf build',
      'cd - && rm -rf build',
      'cd $(mktemp -d) && rm -rf build',
      "git -c alias.x='!rm -rf ~' x"
    ]
  }
  for (const [title, commands] of Object.entries(cases)) {
    it(title, () => {
      const box = project()
      try {
        for (const command of commands) assert.ok(check(command, at(box)), `asks: ${command}`)
        if (!commands.length) {
          const failing = at(box, {
            count: () => {
              throw new Error('boom')
            }
          })
          assert.match(check('rm src/f1.js src/f2.js', failing), /could not be checked \(boom\)/)
        }
      } finally {
        box.cleanup()
      }
    })
  }
  it('keeps ordinary commands allowed', () => {
    const box = project()
    try {
      const pwsh = Buffer.from('Remove-Item -Recurse -Force C:\\Users', 'utf16le').toString('base64')
      assert.ok(check(`pwsh -EncodedCommand ${pwsh}`, at(box)))
      for (const command of [
        'rm file.txt',
        'rm -f src/f1.js',
        'rm -i src/f1.js',
        'rm -v build.log',
        'cd src && rm f1.js',
        'git status && npm test',
        'bash -c "npm test"',
        'find . -name "*.log" -delete',
        'sudo -u www-data ls /var',
        'env NODE_ENV=test node --test',
        'node -e "console.log(1)"',
        'echo {a,b}'
      ])
        assert.equal(check(command, at(box)), null, `passes: ${command}`)
    } finally {
      box.cleanup()
    }
  })
})

describe('delete guard per agent', () => {
  it('wires every agent in its current documented format', () => {
    const box = project()
    try {
      const { lines } = installGuard(box.project, { agents: ALL })
      const text = lines.join('\n')
      assert.doesNotMatch(text, /codex_hooks/)
      assert.match(text, /trusted project and only after you approve it in \/hooks/)
      const read = (rel) => JSON.parse(readFileSync(path.join(box.project, rel), 'utf8'))
      const claude = read('.claude/settings.json').hooks.PreToolUse[0].hooks[0]
      assert.equal(claude.onFailure, 'block')
      const cursor = read('.cursor/hooks.json')
      assert.deepEqual(cursor.hooks.beforeShellExecution[0], {
        command: 'node .agents/hooks/delete-guard.mjs --agent cursor',
        timeout: 15,
        failClosed: true
      })
      const antigravity = read('.agents/hooks.json')['agent-skills-delete-guard']
      assert.equal(antigravity.PreToolUse[0].matcher, 'run_command')
      assert.equal(antigravity.PreToolUse[0].hooks[0].timeout, 15, 'seconds')
      const devin = read('.devin/hooks.v1.json')
      assert.equal(devin.hooks, undefined, 'events at the top level')
      assert.equal(devin.PreToolUse[0].matcher, 'exec')
      const kiro = read('.kiro/hooks/agent-skills-delete-guard.json')
      assert.deepEqual([kiro.version, kiro.hooks[0].trigger, kiro.hooks[0].matcher], ['v1', 'PreToolUse', 'shell'])
      assert.equal(read('.augment/settings.json').hooks.PreToolUse[0].hooks[0].timeout, 15000, 'milliseconds')
      const cline = path.join(box.project, '.clinerules', 'hooks', 'PreToolUse')
      assert.match(readFileSync(cline, 'utf8'), /^#!\/bin\/sh\n/)
      if (process.platform !== 'win32') assert.ok(statSync(cline).mode & 0o100, 'executable')
      const status = cli(['hooks', 'status', '--agent-guard', '--project', box.project], { env: box.env })
      assert.match(status.stdout, new RegExp(`wired for ${ALL.join(', ')}`))
    } finally {
      box.cleanup()
    }
  })

  it('stops a recursive delete outside the project in each agent input format and lets a plain one through', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ALL })
      for (const agent of HOOK_AGENTS) {
        assertStops(agent, runHook(box, agent, INPUTS[agent](OUTSIDE, box.project)))
        const ok = runHook(box, agent, INPUTS[agent](PASSES, box.project))
        assert.deepEqual([ok.code, ok.stdout, ok.stderr], [0, PASS_ANSWER[agent] ?? '', ''], agent)
      }
      const copilotString = { ...INPUTS.copilot(OUTSIDE, box.project), toolArgs: JSON.stringify({ command: OUTSIDE }) }
      assertStops('copilot', runHook(box, 'copilot', copilotString))
      const cursorReason = JSON.parse(runHook(box, 'cursor', INPUTS.cursor(OUTSIDE, box.project)).stdout)
      assert.match(cursorReason.agent_message, /outside the project/)
    } finally {
      box.cleanup()
    }
  })

  it('Antigravity: reads toolCall.args.CommandLine, so run_command no longer slips through', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['antigravity'] })
      for (const command of ['rm -rf ~', 'rm -rf .git', OUTSIDE]) {
        const r = runHook(box, 'antigravity', INPUTS.antigravity(command, box.project))
        assert.equal(JSON.parse(r.stdout).decision, 'ask', command)
      }
      const inside = INPUTS.antigravity('rm -rf dist', path.join(box.project, 'src'))
      assert.equal(JSON.parse(runHook(box, 'antigravity', inside).stdout).decision, 'allow')
      const noCommand = { toolCall: { name: 'run_command', args: { Cwd: box.project } }, workspacePaths: [box.project] }
      assert.equal(JSON.parse(runHook(box, 'antigravity', noCommand).stdout).decision, 'ask', 'fails closed')
    } finally {
      box.cleanup()
    }
  })

  it('fails closed on hook input it cannot read, in every agent format', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ALL })
      for (const agent of HOOK_AGENTS)
        for (const input of ['{ nope', '', '[]', '﻿' + JSON.stringify({ tool_name: 'Bash', tool_input: 3 })])
          assertStops(agent, runHook(box, agent, input))
      const bom = '﻿' + JSON.stringify(INPUTS.cursor(OUTSIDE, box.project))
      assertStops('cursor', runHook(box, 'cursor', bom))
      for (const agent of HOOK_AGENTS) assertStops(agent, runHook(box, agent, '{}'))
      const { command: _dropped, ...noCommand } = INPUTS.cursor(OUTSIDE, box.project)
      assertStops('cursor', runHook(box, 'cursor', JSON.stringify(noCommand)))
    } finally {
      box.cleanup()
    }
  })

  it('Cline: the PreToolUse script cancels the delete, passes other tools and keeps a script of the person', () => {
    const box = project()
    try {
      const own = path.join(box.project, '.clinerules', 'hooks', 'PreToolUse')
      mkdirSync(path.dirname(own), { recursive: true })
      writeFileSync(own, '#!/bin/sh\necho mine\n')
      const kept = installGuard(box.project, { agents: ['cline'] }).lines.join('\n')
      assert.match(kept, /not wired cline: .clinerules\/hooks\/PreToolUse is the person's own file/)
      assert.equal(readFileSync(own, 'utf8'), '#!/bin/sh\necho mine\n')
      rmSync(own)
      installGuard(box.project, { agents: ['cline'] })
      if (process.platform === 'win32') return
      const sh = (input) => {
        const r = spawnSync('sh', [own], { cwd: box.project, env: box.env, input: JSON.stringify(input) })
        return { code: r.status, out: JSON.parse(String(r.stdout).trim()) }
      }
      assert.deepEqual(sh(INPUTS.cline(OUTSIDE, box.project)).out.cancel, true)
      const read = {
        ...INPUTS.cline('', box.project),
        preToolUse: { toolName: 'read_file', parameters: { path: 'a' } }
      }
      assert.deepEqual(sh(read), { code: 0, out: { cancel: false } })
      uninstallGuard(box.project)
      assert.equal(existsSync(own), false)
    } finally {
      box.cleanup()
    }
  })

  it('OpenCode 1.18: the V1 object loads and its tool.execute.before stops the delete; V2 setup does the same', async () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['opencode'] })
      const plugin = path.join(box.project, '.opencode', 'plugins', 'agent-skills-delete-guard.js')
      const mod = await import(pathToFileURL(plugin).href)
      const v1 = mod.default
      assert.equal(typeof v1, 'object')
      assert.equal(typeof v1.id, 'string')
      assert.ok(v1.id.trim())
      assert.equal(typeof v1.server, 'function')
      assert.equal('tui' in v1, false)
      assert.deepEqual(Object.keys(mod), ['default'])
      const hooks = await v1.server({ directory: box.project, worktree: box.project })
      const before = hooks['tool.execute.before']
      await assert.rejects(
        before({ tool: 'bash', sessionID: 's', callID: 'c' }, { args: { command: OUTSIDE } }),
        /outside the project/
      )
      await assert.rejects(
        before({ tool: 'bash' }, { args: { command: 'rm -rf ..', workdir: path.join(box.project, 'src') } }),
        /agent-skills delete guard/
      )
      await before(
        { tool: 'bash' },
        { args: { command: 'rm -rf ../elsewhere', workdir: path.join(box.project, 'src') } }
      )
      await before({ tool: 'bash' }, { args: { command: 'ls' } })
      await before({ tool: 'read' }, { args: { command: OUTSIDE } })
      await assert.rejects(before({ tool: 'bash' }, {}), /could not be read/)
      await assert.rejects(before({ tool: 'bash' }, { args: { command: { line: OUTSIDE } } }), /could not be read/)
      const registered = []
      await v1.setup({
        location: { directory: box.project },
        tool: { hook: async (name, callback) => registered.push([name, callback]) }
      })
      assert.deepEqual(
        registered.map(([name]) => name),
        ['execute.before']
      )
      const [, callback] = registered[0]
      assert.throws(
        () => callback({ tool: 'bash', sessionID: 's', input: { command: OUTSIDE } }),
        /outside the project/
      )
      callback({ tool: 'bash', input: { command: 'ls' } })
      assert.throws(() => callback({ tool: 'bash', input: {} }), /could not be read/)
    } finally {
      box.cleanup()
    }
  })

  it('Copilot and Devin reading .claude/settings.json give one outcome and no double prompt', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['claude', 'copilot', 'devin'] })
      const copilotClaude = {
        hook_event_name: 'PreToolUse',
        session_id: 's1',
        timestamp: '2026-11-19T10:00:00.000Z',
        cwd: box.project,
        tool_name: 'Bash',
        tool_input: { command: OUTSIDE }
      }
      const devinClaude = INPUTS.devin(OUTSIDE)
      const decisions = (runs) => runs.filter((r) => r.code !== 0 || r.stdout).length

      const copilot = [
        runHook(box, 'copilot', INPUTS.copilot(OUTSIDE, box.project)),
        runHook(box, 'claude', copilotClaude, { as: 'copilot' })
      ]
      assert.equal(decisions(copilot), 1, 'Copilot runs both files, one asks')
      assertStops('copilot', copilot[0])
      assert.deepEqual(copilot[1], { code: 0, stdout: '', stderr: '' })

      const devin = [
        runHook(box, 'devin', devinClaude),
        runHook(box, 'claude', devinClaude, { as: 'devin', vars: { DEVIN_PROJECT_DIR: box.project } })
      ]
      assert.equal(decisions(devin), 1, 'Devin runs both files, one blocks')
      assertStops('devin', devin[0])

      assertStops('claude', runHook(box, 'claude', INPUTS.claude(OUTSIDE, box.project)))

      uninstallGuard(box.project, { agents: ['copilot', 'devin'] })
      assertStops('copilot', runHook(box, 'claude', copilotClaude, { as: 'copilot' }))
      assertStops(
        'devin',
        runHook(box, 'claude', devinClaude, { as: 'devin', vars: { DEVIN_PROJECT_DIR: box.project } })
      )
      const plain = runHook(box, 'claude', { ...copilotClaude, tool_input: { command: PASSES } }, { as: 'copilot' })
      assert.deepEqual(plain, { code: 0, stdout: '', stderr: '' })
    } finally {
      box.cleanup()
    }
  })

  it('keeps the person hooks, updates in place and uninstalls only its own entries', () => {
    const box = project()
    try {
      const settings = path.join(box.project, '.claude', 'settings.json')
      mkdirSync(path.dirname(settings))
      const mine = { matcher: 'Write', hooks: [{ type: 'command', command: 'echo mine' }] }
      writeFileSync(settings, JSON.stringify({ model: 'x', hooks: { PreToolUse: [mine] } }))
      const group = path.join(box.project, '.agents', 'hooks.json')
      mkdirSync(path.dirname(group), { recursive: true })
      const gate = { PreToolUse: [{ matcher: 'write_file', hooks: [{ command: './gate.sh' }] }] }
      writeFileSync(group, JSON.stringify({ 'my-gate': gate }))
      const devin = path.join(box.project, '.devin', 'hooks.v1.json')
      mkdirSync(path.dirname(devin))
      writeFileSync(devin, JSON.stringify({ Stop: [{ hooks: [{ type: 'command', command: 'echo done' }] }] }))
      const agents = ['claude', 'codex', 'antigravity', 'devin']
      installGuard(box.project, { agents })
      installGuard(box.project, { agents })
      const data = JSON.parse(readFileSync(settings, 'utf8'))
      assert.equal(data.hooks.PreToolUse.length, 2)
      assert.equal(data.model, 'x')
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(group, 'utf8'))), ['my-gate', 'agent-skills-delete-guard'])
      const status = cli(['hooks', 'status', '--agent-guard', '--project', box.project], { env: box.env })
      assert.match(status.stdout, /current; wired for claude, codex, antigravity, devin/)
      uninstallGuard(box.project)
      assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { model: 'x', hooks: { PreToolUse: [mine] } })
      assert.deepEqual(JSON.parse(readFileSync(group, 'utf8')), { 'my-gate': gate })
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(devin, 'utf8'))), ['Stop'])
      assert.equal(existsSync(path.join(box.project, '.codex', 'hooks.json')), false)
      assert.equal(existsSync(path.join(box.project, '.agents', 'hooks', 'delete-guard.mjs')), false)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a settings file that is not JSON and answers through the CLI', () => {
    const box = project()
    try {
      mkdirSync(path.join(box.project, '.gemini'))
      writeFileSync(path.join(box.project, '.gemini', 'settings.json'), '{ nope')
      const r = cli(['hooks', 'install', '--agent-guard', '--agents', 'gemini', '--project', box.project], {
        env: box.env
      })
      assert.equal(r.code, 1)
      assert.match(r.stderr, /not valid JSON/)
      const g = cli(['guard', 'rm -rf ~', '--project', box.project], { env: box.env })
      assert.equal(g.code, 2)
      assert.match(g.stdout, /home folder/)
    } finally {
      box.cleanup()
    }
  })

  it('Antigravity: the project is the workspace, not the working folder the model chose', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['antigravity'] })
      const elsewhere = path.join(box.dir, 'elsewhere')
      mkdirSync(path.join(elsewhere, 'build'), { recursive: true })
      const moved = INPUTS.antigravity('rm -rf build', elsewhere)
      moved.workspacePaths = [box.project]
      assert.equal(JSON.parse(runHook(box, 'antigravity', moved).stdout).decision, 'ask', 'a Cwd outside the workspace')
      delete moved.workspacePaths
      assert.equal(JSON.parse(runHook(box, 'antigravity', moved).stdout).decision, 'ask', 'no workspace: install root')
      const inside = INPUTS.antigravity('rm -rf dist', path.join(box.project, 'src'))
      inside.workspacePaths = [box.project]
      assert.equal(JSON.parse(runHook(box, 'antigravity', inside).stdout).decision, 'allow')
    } finally {
      box.cleanup()
    }
  })

  it("counts another agent's own entry only when its matcher covers that agent's shell tool", () => {
    assert.ok(matcherCovers(undefined, 'exec') && matcherCovers('*', 'exec') && matcherCovers('exec|Bash', 'exec'))
    assert.ok(!matcherCovers('Read', 'exec') && !matcherCovers('execute', 'exec') && !matcherCovers('(', 'exec'))
    const box = sandbox()
    try {
      const file = path.join(box.project, '.devin', 'hooks.v1.json')
      mkdirSync(path.dirname(file), { recursive: true })
      const entry = (matcher) => ({
        PreToolUse: [
          { matcher, hooks: [{ type: 'command', command: 'node .agents/hooks/delete-guard.mjs --agent devin' }] }
        ]
      })
      writeFileSync(file, JSON.stringify(entry('Read')))
      assert.equal(ownEntryWired(box.project, 'devin'), false)
      writeFileSync(file, JSON.stringify(entry('exec')))
      assert.equal(ownEntryWired(box.project, 'devin'), true)
      writeFileSync(file, JSON.stringify({ PreToolUse: [{ matcher: 'exec', hooks: [] }], note: 'delete-guard.mjs' }))
      assert.equal(ownEntryWired(box.project, 'devin'), false, 'the mark must be in the entry itself')
    } finally {
      box.cleanup()
    }
  })

  it('doctor warns where a wired guard does not run: old OpenCode, Claude Code on Windows without Git Bash', () => {
    const box = project()
    try {
      installGuard(box.project, { agents: ['opencode', 'claude'] })
      const opts = (version, extra = {}) => ({ env: {}, platform: 'linux', version: () => version, ...extra })
      assert.match(guardWarnings(box.project, opts([1, 18, 0])).join(), /OpenCode 1\.18\.0 does not load/)
      assert.deepEqual(guardWarnings(box.project, opts([1, 18, 29])), [])
      assert.deepEqual(guardWarnings(box.project, opts(null)), [], 'no OpenCode found: nothing to say')
      const windows = opts(null, { platform: 'win32', which: () => null })
      assert.match(guardWarnings(box.project, windows).join(), /no Git Bash/)
      windows.env = { CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Git\\bin\\bash.exe' }
      assert.deepEqual(guardWarnings(box.project, windows), [])
    } finally {
      box.cleanup()
    }
  })
})
