/*
 * This file tests the Polish output of install, uninstall and sync, whose words live in cli/lang/<lang>/install.json
 * (one file per command group, merged into the language by cli/lib/lang.mjs): the same keys in both languages, a
 * project install, a second run and an uninstall in Polish, and English by default.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { words } from '../cli/lib/lang.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const file = (lang) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, 'install.json'), 'utf8'))

describe('install, uninstall and sync in Polish', () => {
  it('has the same install keys in English and Polish, merged into the language', () => {
    assert.deepEqual(Object.keys(file('pl')).sort(), Object.keys(file('en')).sort())
    assert.equal(words('pl')['install.try'], 'Wypróbuj')
  })

  it('installs, finds it up to date and uninstalls in Polish', () => {
    const box = sandbox()
    try {
      const base = ['--target', 'claude', '--project', box.project, '--skills', 'task', '--no-detect']
      const first = cli(['install', ...base, '--lang', 'pl'], { env: box.env })
      assert.equal(first.code, 0, first.out)
      assert.match(first.stdout, /^instalacja claude · zakres project \(/m)
      assert.match(first.stdout, /^Zmiany: [1-9]\d*\.$/m)
      assert.match(first.stdout, /^Wypróbuj: claude: /m)
      const again = cli(['install', ...base], { env: { ...box.env, AGENT_SKILLS_LANG: 'pl' } })
      assert.match(again.stdout, /, aktualne\)$/m)
      assert.match(again.stdout, /^Zmiany: 0\.$/m)
      const sync = cli(['sync', '--dry-run', '--lang', 'pl'], { env: box.env })
      assert.match(sync.stdout, /aktualne\)/)
      const off = cli(['uninstall', '--target', 'claude', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(off.stdout, /^odinstalowanie claude · zakres project$/m)
      assert.match(off.stdout, /^Usunięte: [1-9]\d*\.$/m)
      const none = cli(['uninstall', '--target', 'claude', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(none.stdout, /^nic nie zapisano dla tego celu i zakresu$/m)
    } finally {
      box.cleanup()
    }
  })

  it('keeps English by default and says nothing is installed in Polish', () => {
    const box = sandbox()
    try {
      const en = cli(['sync'], { env: box.env })
      assert.match(en.stdout, /^Nothing installed yet\.$/m)
      const pl = cli(['sync', '--lang', 'pl'], { env: box.env })
      assert.match(pl.stdout, /^Jeszcze nic nie zainstalowano\.$/m)
    } finally {
      box.cleanup()
    }
  })
})
