/*
 * This file tests the Polish output of the task skill's tracker client (skills/task/scripts/tasks.mjs): the words in
 * scripts/lang/<lang>.json are copies of the CLI's cli/lang/<lang>/tasks.json that `manifest --check` keeps equal,
 * the same keys and placeholders in both languages, and help, notes, the local list, check and an unknown command in
 * Polish with --lang pl or AGENT_SKILLS_LANG=pl, English by default.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { SHARED_COPIES } from '../cli/lib/skills.mjs'
import { run } from '../skills/task/scripts/tasks.mjs'
import { REPO, sandbox } from './helpers.mjs'

const read = (rel) => readFileSync(path.join(REPO, rel), 'utf8')
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('tasks in Polish', () => {
  it('keeps the skill copies equal to the CLI words, with the same keys and placeholders', () => {
    for (const lang of ['en', 'pl']) {
      const source = `cli/lang/${lang}/tasks.json`
      const copy = `skills/task/scripts/lang/${lang}.json`
      assert.ok(
        SHARED_COPIES.some(([s, copies]) => s === source && copies.includes(copy)),
        `${copy} is a checked copy`
      )
      assert.equal(read(copy), read(source))
    }
    const en = JSON.parse(read('cli/lang/en/tasks.json'))
    const pl = JSON.parse(read('cli/lang/pl/tasks.json'))
    assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
  })

  it('answers in Polish with --lang pl or AGENT_SKILLS_LANG=pl and in English by default', async () => {
    const box = sandbox()
    try {
      const out = []
      const exec = (args, env = box.env) => run(args, { cwd: box.project, env, print: (...a) => out.push(a.join(' ')) })
      await exec(['help', '--lang', 'pl'])
      assert.match(out.join('\n'), /^tasks: klient trackera dla skilla task/)
      out.length = 0
      await exec(['notes', '12', '--lang', 'pl'])
      assert.match(out[0], /^Jeszcze brak notatek: .*tasks notes 12 --init/)
      out.length = 0
      await exec(['list', '--local'], { ...box.env, AGENT_SKILLS_LANG: 'pl' })
      assert.deepEqual(out, ['Jeszcze brak zadań w .skribly/tasks/.'])
      out.length = 0
      await exec(['check', '--offline', '--lang', 'pl'])
      assert.match(out.join('\n'), /^redmine {2}nieskonfigurowany \(REDMINE_URL/m)
      out.length = 0
      await exec(['list', '--local'])
      assert.deepEqual(out, ['No tasks in .skribly/tasks/ yet.'])
      await assert.rejects(exec(['nope', '--lang', 'pl']), /nieznane polecenie "nope"/)
      await assert.rejects(exec(['help', '--lang', 'de']), /unknown language "de"/)
    } finally {
      box.cleanup()
    }
  })
})
