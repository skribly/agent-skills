/*
 * This file tests the language of the command line texts.
 * English and Polish have the same keys and the same placeholders; `--lang pl` and AGENT_SKILLS_LANG=pl print the
 * init summary, the doctor report with its problems, `project list|enable|disable` and `rules --check` in Polish;
 * the default, --json and the system LANG keep English, and an unknown language is a one-line error.
 */

import assert from 'node:assert/strict'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { doctor, formatDoctor } from '../cli/lib/doctor.mjs'
import { pickLanguage, text, words } from '../cli/lib/lang.mjs'
import { formatFindings } from '../cli/lib/rules.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('command line language', () => {
  it('has the same keys and placeholders in English and Polish', () => {
    const en = words('en')
    const pl = words('pl')
    assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) assert.deepEqual(placeholders(pl[key]), placeholders(en[key]), key)
  })

  it('picks the flag, then AGENT_SKILLS_LANG, never LANG', () => {
    assert.equal(pickLanguage(undefined, { LANG: 'pl_PL.UTF-8' }), 'en')
    assert.equal(pickLanguage(undefined, { AGENT_SKILLS_LANG: 'PL' }), 'pl')
    assert.equal(pickLanguage('en', { AGENT_SKILLS_LANG: 'pl' }), 'en')
    assert.throws(() => pickLanguage('de', {}), /unknown language "de"/)
    assert.equal(text('pl')('no.such.key'), 'no.such.key')
    assert.equal(text('pl')('init.written', { count: 3 }), 'Zapisano zmian: 3.')
  })

  it('prints the doctor report in Polish', () => {
    const box = sandbox()
    try {
      const pl = cli(['doctor', '--lang', 'pl'], { env: box.env })
      assert.match(pl.stdout, /^Agenci$/m)
      assert.match(pl.stdout, /^Instalacje \(rejestr: /m)
      assert.match(pl.stdout, /^(Problemy|Nie znaleziono problemów\.)$/m)
      const en = cli(['doctor'], { env: { ...box.env, LANG: 'pl_PL.UTF-8' } })
      assert.match(en.stdout, /^Agents$/m)
    } finally {
      box.cleanup()
    }
  })

  it('prints the init summary in Polish', () => {
    const box = sandbox()
    try {
      const project = path.join(box.dir, 'laravel-app')
      cpSync(path.join(REPO, 'test', 'fixtures', 'projects', 'laravel-app'), project, { recursive: true })
      const pl = cli(['init', '--project', project, '--agents', 'claude', '--dry-run', '--lang', 'pl'], {
        env: box.env
      })
      assert.equal(pl.code, 0, pl.out)
      assert.match(pl.stdout, /^Wykryto: php, laravel · composer · tagi stosu /m)
      assert.match(pl.stdout, /^Próba: zmian do wprowadzenia: \d+, nic nie zapisano\.$/m)
      assert.match(pl.stdout, /^Agenci: claude \(wybrani przez --agents\)$/m)
      assert.match(pl.stdout, /docker \(wymaga: docker\)/)
      assert.match(pl.stdout, /^Foldery robocze: \.tasks\/plans\/README\.md zostałby utworzony/m)
      assert.doesNotMatch(pl.stdout, /chosen with|\(needs|would write|kept|wrote/)
      mkdirSync(path.join(project, '.claude'))
      const found = cli(['init', '--project', project, '--dry-run', '--lang', 'pl'], { env: box.env })
      assert.match(found.stdout, /^Agenci: claude.*\(znalezieni: claude \(pliki w tym projekcie\)/m)
      const json = cli(['init', '--project', project, '--agents', 'claude', '--dry-run', '--json', '--lang', 'pl'], {
        env: box.env
      })
      assert.equal(JSON.parse(json.stdout).agentsSource, 'chosen with --agents')
      const env = cli(['init', '--project', project, '--agents', 'claude', '--dry-run'], {
        env: { ...box.env, AGENT_SKILLS_LANG: 'pl' }
      })
      assert.match(env.stdout, /^Cofnięcie: agent-skills uninstall/m)
      const en = cli(['init', '--project', project, '--agents', 'claude', '--dry-run'], {
        env: { ...box.env, LANG: 'pl_PL.UTF-8' }
      })
      assert.match(en.stdout, /^Found: php, laravel/m)
      const bad = cli(['init', '--project', project, '--dry-run', '--lang', 'de'], { env: box.env })
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /unknown language "de"/)
    } finally {
      box.cleanup()
    }
  })

  it('names doctor problems in Polish and keeps --json in English', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'skills-lock.json'), '{')
      const pl = formatDoctor(doctor({ project: box.project, env: box.env, say: text('pl') }), text('pl'))
      assert.match(pl, /^ {2}- Nie da się odczytać skills-lock\.json tego projektu: /m)
      assert.match(pl, /^ {4}Naprawa: popraw lub usuń skills-lock\.json/m)
      assert.match(pl, /nieskonfigurowane: /)
      assert.match(
        pl,
        /^ {2}strażnik usuwania \.agents\/hooks\/delete-guard\.mjs: brak; podpięty dla: żadnego agenta$/m
      )
      assert.match(pl, /^ {2}atrybucja Claude: /m)
      assert.match(pl, /^ {2}hook commit-msg: - \(to nie jest repozytorium git: /m)
      const json = cli(['doctor', '--json', '--lang', 'pl', '--project', box.project], { env: box.env })
      assert.match(JSON.parse(json.stdout).problems.join('\n'), /cannot be read: .*\. Fix: fix or delete/)
    } finally {
      box.cleanup()
    }
  })

  it('prints project list and its switches in Polish', () => {
    const box = sandbox()
    try {
      const list = cli(['project', 'list', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.equal(list.code, 0, list.out)
      assert.match(list.stdout, / · tagi stosu /)
      assert.match(list.stdout, /^zainstalowane: 0 · agent-skills project disable/m)
      assert.match(list.stdout, /(pasuje|pominięty)/)
      const off = cli(['project', 'disable', 'review', '--project', box.project, '--dry-run', '--lang', 'pl'], {
        env: box.env
      })
      assert.equal(off.code, 0, off.out)
      assert.match(off.stdout, /^Próba: wyłączono by review w .* \(nic nie zapisano\)$/m)
    } finally {
      box.cleanup()
    }
  })

  it('prints the rules --check summary in Polish', () => {
    const result = {
      rules: 4,
      reviewOnly: 2,
      scanned: 7,
      findings: [],
      truncated: false,
      skipped: [{ reason: 'not-in-project', tech: 'php' }]
    }
    const pl = formatFindings(result, text('pl'))
    assert.match(pl, /^Znaleziska: 0 w plikach: 7, reguły ze sprawdzeniem: 4\.$/m)
    assert.match(pl, /^Reguły tylko do przeglądu .*: 2;/m)
    assert.match(pl, /^Pominięte reguły dla technologii, których nie ma w projekcie \(1: php\)/m)
    assert.match(formatFindings(result), /^0 finding\(s\) in 7 file\(s\), 4 rule\(s\) with a check\.$/m)
  })
})
