/*
 * Tests of skills/verify/scripts/running.mjs: a live Next.js dev lock is reported as running with its URL, its MCP
 * endpoint and the issues of its log; a lock whose process is gone is stale; a Rails pid file is read; and an empty
 * project reports that nothing runs. A real local TCP server stands in for the dev server; nothing else is started.
 */

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { describe, it } from 'node:test'
import { format, logIssues, running } from '../skills/verify/scripts/running.mjs'
import { sandbox } from './helpers.mjs'

const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), text)
}

describe('verify: running.mjs', () => {
  it('reports a live Next.js dev server with its URL, MCP endpoint and log issues', async () => {
    const box = sandbox()
    const server = net.createServer((s) => s.end())
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = server.address()
      const lock = { pid: process.pid, port, hostname: 'localhost', appUrl: `http://localhost:${port}`, startedAt: 1 }
      write(box.dir, '.next/dev/lock', JSON.stringify(lock))
      write(box.dir, '.next/dev/logs/next-development.log', 'ready\n[browser] Error: x is undefined\ncompiled\n')
      const [entry] = await running(box.dir, { log: 5 })
      assert.equal(entry.state, 'running')
      assert.equal(entry.pid, process.pid)
      assert.equal(entry.answers, true)
      assert.equal(entry.mcp, `http://localhost:${port}/_next/mcp`)
      assert.deepEqual(entry.issues, ['[browser] Error: x is undefined'])
      assert.match(format([entry]), /reuse it, do not start a second copy/)
      assert.match(format([entry]), /get_compilation_issues/)
    } finally {
      server.close()
      box.cleanup()
    }
  })

  it('calls a lock without a live process stale and reads a Rails pid file', async () => {
    const box = sandbox()
    try {
      write(box.dir, '.next/dev/lock', JSON.stringify({ pid: 2 ** 22 + 7, port: 3000 }))
      write(box.dir, 'tmp/pids/server.pid', `${process.pid}\n`)
      const list = await running(box.dir)
      assert.deepEqual(
        list.map((e) => [e.framework, e.state]),
        [
          ['Next.js', 'stale'],
          ['Rails', 'running']
        ]
      )
      assert.match(format(list), /\.next\/dev\/lock is stale/)
    } finally {
      box.cleanup()
    }
  })

  it('reports nothing running in an empty project and keeps only issue lines of a log', async () => {
    const box = sandbox()
    try {
      assert.deepEqual(await running(box.dir), [])
      assert.match(format([]), /^nothing running found/)
      assert.deepEqual(logIssues('a\nWARN slow\nb\n⨯ failed to compile\n', 1), ['⨯ failed to compile'])
    } finally {
      box.cleanup()
    }
  })
})
