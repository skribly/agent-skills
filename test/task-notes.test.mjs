/*
 * Tests the notes-first part of the task skill: `tasks notes <id>` prints the person's own NOTES.md of the task, says
 * when there is none, writes the template with --init (kept out of git) and refuses an id that would leave the task folders.
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, initRepo, sandbox } from './helpers.mjs'

describe('tasks notes', () => {
  it('prints the notes, writes the template on --init and refuses a path id', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const run = (...args) => cli(['tasks', 'notes', ...args], { env: box.env, cwd: box.project })
      const none = run('482')
      assert.equal(none.code, 0)
      assert.match(none.stdout, /No notes yet: \.skribly\/tasks\/482\/NOTES\.md/)
      assert.equal(existsSync(path.join(box.project, '.skribly', 'tasks', '482')), false)
      const init = run('482', '--init')
      assert.equal(init.code, 0)
      const file = path.join(box.project, '.skribly', 'tasks', '482', 'NOTES.md')
      const text = readFileSync(file, 'utf8')
      assert.match(text, /^# Notes: 482\n/)
      assert.match(text, /## Where to look/)
      assert.match(readFileSync(path.join(box.project, '.git', 'info', 'exclude'), 'utf8'), /^\/\.skribly\/tasks\/$/m)
      const shown = run('482')
      assert.equal(shown.stdout.trim(), text.trimEnd())
      assert.equal(run('../x', '--init').code, 1)
      assert.equal(run('..').code, 1)
    } finally {
      box.cleanup()
    }
  })
})
