/*
 * Tests of the Polish output of the static `eval` report, of `rules --write` and of the empty `rules` listing, whose
 * words live in cli/lang/<lang>/eval.json and rules-files.json: the same keys in both languages, English text that
 * did not change, Polish with --lang pl or AGENT_SKILLS_LANG=pl, and English `--json`.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { formatStatic } from '../cli/lib/evals.mjs'
import { formatRuleFiles } from '../cli/lib/rule-files.mjs'
import { text, words } from '../cli/lib/lang.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const file = (lang, group) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, `${group}.json`), 'utf8'))

const result = (ok) => ({
  name: 'task',
  ok,
  problems: [],
  prompts: [
    { ok, expected: true, prompt: 'do it', top: { name: 'task', score: 3 }, own: { score: 3 } },
    { ok: false, expected: false, prompt: 'no', top: null, own: null }
  ],
  checks: [{ ok: true, skipped: true, label: 'file', detail: 'x' }]
})

describe('eval and rules in Polish', () => {
  it('has the same keys in English and Polish, merged into the language', () => {
    for (const group of ['eval', 'rules-files']) {
      assert.deepEqual(Object.keys(file('pl', group)).sort(), Object.keys(file('en', group)).sort())
    }
    assert.equal(words('pl')['eval.statusFail'], 'BŁĄD')
  })

  it('keeps the English static report as it was', () => {
    const out = formatStatic([result(true)], { verbose: true })
    assert.equal(
      out,
      [
        'ok   task prompts 1/2, checks 0/1, 1 skipped',
        '       pass must trigger "do it": routed to task (3), task 3',
        '       fail must not trigger "no": no route',
        '       skip file x',
        'static eval: 1 skills, 0 failing; prompts 1/2, checks 0/1, 1 skipped (outside this repository; --allow-checks runs them)'
      ].join('\n')
    )
  })

  it('prints the static report in Polish', () => {
    const out = formatStatic([result(false)], { verbose: false }, text('pl'))
    assert.match(out, /^BŁĄD task zapytania 0\/2, kontrole 0\/1, pominięte: 1$/m)
    assert.match(out, /błąd powinno uruchomić "do it": skierowane do task \(3\), task 3/)
    assert.match(out, /błąd nie powinno uruchomić "no": brak trasy/)
    assert.match(out, /^ewaluacja statyczna: umiejętności 1, z błędem 1; zapytania 0\/2/m)
  })

  it('runs eval in Polish and keeps --json in English', () => {
    const pl = cli(['eval', '--skill', 'task', '--lang', 'pl'])
    assert.equal(pl.code, 0, pl.out)
    assert.match(pl.stdout, /^ok   task zapytania \d+\/\d+, kontrole \d+\/\d+$/m)
    const json = cli(['eval', '--skill', 'task', '--json', '--lang', 'pl'])
    assert.equal(JSON.parse(json.stdout)[0].name, 'task')
    const en = cli(['eval', '--skill', 'task'])
    assert.match(en.stdout, /^ok   task prompts \d+\/\d+, checks \d+\/\d+$/m)
  })

  it('writes rule files in English and Polish', () => {
    const items = [
      { action: 'create', rel: '.cursor/rules/a.mdc', agent: 'cursor' },
      { action: 'kept', rel: '.cursor/rules/b.mdc', agent: 'cursor' }
    ]
    assert.equal(
      formatRuleFiles(items, { dryRun: true }),
      'would write .cursor/rules/a.mdc\nkept (not generated; --force replaces it) .cursor/rules/b.mdc\n2 rule file(s) for 1 agent(s).'
    )
    assert.equal(
      formatRuleFiles(items, { dryRun: true }, text('pl')),
      'zostałby: zapisz .cursor/rules/a.mdc\nzostawiony (nie wygenerowany; --force go zastąpi) .cursor/rules/b.mdc\nPliki reguł: 2, agenci: 1.'
    )
    const box = sandbox()
    try {
      const args = ['rules', '--write', '--agents', 'cursor', '--tech', 'docker', '--project', box.project, '--dry-run']
      const pl = cli([...args, '--lang', 'pl'], { env: box.env })
      assert.equal(pl.code, 0, pl.out)
      assert.match(pl.stdout, /^zostałby: zapisz /m)
      assert.match(pl.stdout, /^Pliki reguł: 1, agenci: 1\.$/m)
    } finally {
      box.cleanup()
    }
  })
})
