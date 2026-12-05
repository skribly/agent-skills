/*
 * This file tests the Polish output of `hooks` (the commit-msg hook and the delete guard) and `guard`, whose words
 * live in cli/lang/<lang>/hooks.json: the same keys and placeholders in both languages, an install, a status and an
 * uninstall in Polish, the guard's answer in Polish, and English by default.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, initRepo, REPO, sandbox } from './helpers.mjs'

const words = (lang) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, 'hooks.json'), 'utf8'))
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('hooks and guard in Polish', () => {
  it('has the same keys and placeholders in English and Polish', () => {
    const en = words('en')
    const pl = words('pl')
    assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
  })

  it('installs, reports and removes the hook and the delete guard in Polish', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const base = ['--project', box.project, '--lang', 'pl']
      const installed = cli(['hooks', 'install', ...base], { env: box.env })
      assert.equal(installed.code, 0, installed.out)
      assert.match(installed.stdout, /^zainstalowano .*commit-msg$/m)
      const status = cli(['hooks', 'status', ...base], { env: box.env })
      assert.match(status.stdout, /^hook commit-msg zainstalowany w /m)
      assert.match(status.stdout, /^ochrona przed usuwaniem .*: brak; podpięta dla: żaden agent$/m)
      const guard = cli(['hooks', 'install', '--agent-guard', '--agents', 'claude', ...base], { env: box.env })
      assert.equal(guard.code, 0, guard.out)
      assert.match(guard.stdout, /^skopiowano /m)
      assert.match(guard.stdout, /^podpięto claude: /m)
      assert.match(guard.stdout, /^Zatwierdź .* razem z plikami hooków/m)
      const removed = cli(['hooks', 'uninstall', ...base], { env: box.env })
      assert.match(removed.stdout, /^usunięto .*commit-msg$/m)
      assert.match(
        cli(['hooks', 'status', '--project', box.project], { env: box.env }).stdout,
        /^commit-msg hook not installed in /m
      )
    } finally {
      box.cleanup()
    }
  })

  it('answers the guard question in Polish', () => {
    const ok = cli(['guard', 'git', 'status', '--lang', 'pl'])
    assert.equal(ok.code, 0, ok.out)
    assert.equal(ok.stdout.trim(), 'ok: ochrona przed usuwaniem przepuszcza to polecenie')
    assert.match(cli(['guard', '--lang', 'pl']).out, /użycie: agent-skills guard/)
  })
})
