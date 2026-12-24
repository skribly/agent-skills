/*
 * Tests `agent-skills mcp` over the JSON-RPC exchange, as a client sees it: the real command started in a sandbox
 * with its messages on stdin. Covers the handshake and the version it settles on, the three read-only tools and their
 * filters, validation of a good and a broken skill, the paths it must refuse (outside the project, through a link),
 * wrong arguments as tool errors, malformed and oversized lines, and `mcp-smoke` against the server itself.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { createServer, MAX_LINE, PROTOCOLS, serve } from '../cli/lib/mcp-server.mjs'
import { cli, CLI, REPO, sandbox } from './helpers.mjs'

const manifest = JSON.parse(readFileSync(path.join(REPO, 'skills.json'), 'utf8'))
const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, params })
const callTool = (id, name, args) => request(id, 'tools/call', { name, arguments: args })

function exchange(box, messages) {
  const input = messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join('\n')
  const r = spawnSync(process.execPath, [CLI, 'mcp'], { env: box.env, cwd: box.project, input, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '')
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function inSandbox(run) {
  const box = sandbox()
  try {
    return run(box)
  } finally {
    box.cleanup()
  }
}

const direct = (project) => {
  const answer = createServer({ repo: REPO, project })
  return (name, args) => answer(JSON.stringify(callTool(1, name, args)))
}

describe('mcp server', () => {
  it('shakes hands, stays silent on notifications and lists three read-only tools', () =>
    inSandbox((box) => {
      const answers = exchange(box, [
        request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't' } }),
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        request('two', 'ping'),
        request(3, 'tools/list')
      ])
      assert.deepEqual(
        answers.map((a) => a.id),
        [1, 'two', 3]
      )
      assert.equal(answers[0].result.protocolVersion, '2025-06-18')
      assert.equal(answers[0].result.serverInfo.name, 'agent-skills')
      assert.deepEqual(answers[1].result, {})
      const { tools } = answers[2].result
      assert.deepEqual(
        tools.map((t) => t.name),
        ['list_skills', 'describe_skill', 'validate_skill']
      )
      for (const t of tools) {
        assert.equal(t.annotations.readOnlyHint, true)
        assert.equal(t.inputSchema.type, 'object')
      }
    }))

  it('offers its newest protocol version for one it does not know', () => {
    const answer = createServer({ repo: REPO })
    const r = answer(JSON.stringify(request(1, 'initialize', { protocolVersion: '1999-01-01' })))
    assert.equal(r.result.protocolVersion, PROTOCOLS[0])
  })

  it('lists, describes and validates skills of the catalogue', () =>
    inSandbox((box) => {
      const [all, audits, found, short, full, valid] = exchange(box, [
        callTool(1, 'list_skills'),
        callTool(2, 'list_skills', { category: 'audit', target: 'codex' }),
        callTool(3, 'list_skills', { query: 'Database  migrations' }),
        callTool(4, 'describe_skill', { name: 'plan' }),
        callTool(5, 'describe_skill', { name: 'plan', instructions: true }),
        callTool(6, 'validate_skill', { name: 'plan' })
      ]).map((a) => {
        assert.deepEqual(JSON.parse(a.result.content[0].text), a.result.structuredContent)
        return a.result.structuredContent
      })
      assert.equal(all.count, manifest.skills.length)
      assert.ok(audits.count > 0 && audits.skills.every((s) => s.category === 'audit'))
      assert.ok(found.skills.some((s) => s.name === 'db-migrations'))
      assert.ok(short.files.includes('SKILL.md'))
      assert.equal(short.description, manifest.skills.find((s) => s.name === 'plan').description)
      assert.equal(short.instructions, undefined)
      assert.ok(full.instructions.length > 200)
      assert.ok(!full.instructions.startsWith('---'))
      assert.deepEqual(valid, { skill: 'plan', valid: true, errors: [] })
    }))

  it('validates a skill folder of the project and names what is wrong', () =>
    inSandbox((box) => {
      cpSync(path.join(REPO, 'skills', 'plan'), path.join(box.project, 'mine', 'plan'), { recursive: true })
      mkdirSync(path.join(box.project, 'mine', 'broken'))
      writeFileSync(path.join(box.project, 'mine', 'broken', 'SKILL.md'), '---\nname: Other\n---\n[x](gone.md)\n')
      mkdirSync(path.join(box.project, 'mine', 'bare'))
      writeFileSync(path.join(box.project, 'mine', 'bare', 'SKILL.md'), 'no front matter\n')
      const call = direct(box.project)
      assert.equal(call('validate_skill', { path: 'mine/plan' }).result.structuredContent.valid, true)
      assert.equal(call('validate_skill', { path: 'mine/plan/SKILL.md' }).result.structuredContent.valid, true)
      const broken = call('validate_skill', { path: 'mine/broken' }).result.structuredContent
      assert.equal(broken.valid, false)
      assert.ok(broken.errors.some((e) => e.includes('must match the folder name')))
      assert.ok(broken.errors.some((e) => e.includes('broken link gone.md')))
      const bare = call('validate_skill', { path: 'mine/bare' }).result.structuredContent
      assert.match(bare.errors[0], /missing front matter/)
    }))

  it('refuses a path outside the project, also through a link, with one answer', () =>
    inSandbox((box) => {
      const secret = path.join(box.dir, 'elsewhere')
      mkdirSync(secret)
      writeFileSync(path.join(secret, 'SKILL.md'), '---\nname: elsewhere\n---\n')
      const call = direct(box.project)
      const paths = ['../elsewhere', secret, '../missing', 'missing', '.', '..']
      if (process.platform !== 'win32') {
        symlinkSync(secret, path.join(box.project, 'linked'))
        paths.push('linked')
      }
      const texts = paths.map((p) => {
        const { result } = call('validate_skill', { path: p })
        assert.equal(result.isError, true, p)
        return result.content[0].text
      })
      assert.equal(new Set(texts).size, 1)
      if (process.platform !== 'win32') {
        mkdirSync(path.join(box.project, 'half'))
        symlinkSync(path.join(secret, 'SKILL.md'), path.join(box.project, 'half', 'SKILL.md'))
        assert.match(call('validate_skill', { path: 'half' }).result.content[0].text, /symbolic link/)
      }
    }))

  it('answers wrong arguments as tool errors the model can correct', () => {
    const call = direct(REPO)
    const cases = [
      ['list_skills', { category: 'nope' }, /category must be one of/],
      ['list_skills', { limit: 3 }, /unknown argument limit/],
      ['list_skills', { query: 'x'.repeat(201) }, /at most 200/],
      ['list_skills', [], /must be an object/],
      ['describe_skill', {}, /name is required/],
      ['describe_skill', { name: 7 }, /must be a string/],
      ['describe_skill', { name: '../plan' }, /no skill with this name/],
      ['validate_skill', {}, /either name or path/],
      ['validate_skill', { name: 'plan', path: 'skills/plan' }, /either name or path/]
    ]
    for (const [name, args, expected] of cases) {
      const { result } = call(name, args)
      assert.equal(result.isError, true, name)
      assert.match(result.content[0].text, expected)
    }
  })

  it('answers malformed messages with JSON-RPC errors and keeps running', () =>
    inSandbox((box) => {
      const answers = exchange(box, [
        '{not json',
        'null',
        '[]',
        { jsonrpc: '2.0', id: null, method: 'ping' },
        request(1, 'resources/list'),
        request(2, 'toString'),
        { jsonrpc: '2.0', id: 3, method: 'tools/list', params: [] },
        callTool(4, 'delete_skill', {}),
        { jsonrpc: '2.0', id: 5, result: {} },
        '',
        request(6, 'ping')
      ])
      assert.deepEqual(
        answers.map((a) => [a.id, a.error?.code]),
        [
          [null, -32700],
          [null, -32600],
          [null, -32600],
          [null, -32600],
          [1, -32601],
          [2, -32601],
          [3, -32602],
          [4, -32602],
          [6, undefined]
        ]
      )
    }))

  it('joins a message that arrives in pieces and refuses one over the limit', async () => {
    const input = new PassThrough()
    const output = new PassThrough({ encoding: 'utf8' })
    const done = serve(createServer({ repo: REPO }), { input, output })
    const ping = `${JSON.stringify(request('ż', 'ping'))}\n`
    const bytes = Buffer.from(ping)
    for (const byte of bytes) input.write(Buffer.from([byte]))
    input.write('x'.repeat(MAX_LINE))
    input.write('x\n')
    input.end(ping.trim())
    await done
    const answers = output
      .read()
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    assert.deepEqual(
      answers.map((a) => [a.id, a.error?.code]),
      [
        ['ż', undefined],
        [null, -32600],
        ['ż', undefined]
      ]
    )
  })

  it('passes mcp-smoke, the client side of this library', () =>
    inSandbox((box) => {
      const node = process.execPath.split(path.sep).join('/')
      writeFileSync(
        path.join(box.project, '.mcp.json'),
        JSON.stringify({ mcpServers: { catalogue: { command: node, args: [CLI, 'mcp'] } } })
      )
      const r = cli(['mcp-smoke', '--project', box.project], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.out, /catalogue.*3 tools.*called list_skills/)
    }))

  it('names a project folder that does not exist, in both languages', () =>
    inSandbox((box) => {
      const gone = path.join(box.project, 'gone')
      const en = cli(['mcp', '--project', gone], { env: box.env })
      assert.equal(en.code, 1)
      assert.match(en.stderr, /no folder/)
      assert.match(cli(['mcp', '--project', gone, '--lang', 'pl'], { env: box.env }).stderr, /nie ma folderu/)
    }))
})
