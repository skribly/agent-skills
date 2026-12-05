/*
 * This file tests the Polish output of `permissions`, `statusline install` and `config attribution`, whose words live
 * in cli/lang/<lang>/settings.json: the same keys and placeholders in both languages, each command's lines and
 * errors in Polish, and English by default.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, REPO, sandbox } from './helpers.mjs'

const words = (lang) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, 'settings.json'), 'utf8'))
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('permissions, statusline install and config in Polish', () => {
  it('has the same keys and placeholders in English and Polish', () => {
    const en = words('en')
    const pl = words('pl')
    assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
  })

  it('speaks Polish in each command and English by default', () => {
    const box = sandbox()
    try {
      const pl = ['--lang', 'pl']
      assert.match(
        cli(['permissions', '--project', box.project, ...pl], { env: box.env }).out,
        /brak \.skribly\/project\.json/
      )
      mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
      writeFileSync(
        path.join(box.project, '.skribly', 'project.json'),
        JSON.stringify({ version: 1, commands: { test: 'npm test', format: 'npm run format' } })
      )
      const perms = cli(['permissions', '--project', box.project, '--agents', 'claude', '--dry-run', ...pl], {
        env: box.env
      })
      assert.equal(perms.code, 0, perms.out)
      assert.match(perms.stdout, /^claude +\.claude\/settings\.json: dodałoby \d+ \(/m)
      assert.match(cli(['permissions', '--agents', 'nope', ...pl], { env: box.env }).out, /nie znam pliku listy/)
      assert.match(
        cli(['statusline', 'install', '--dry-run', ...pl], { env: box.env }).stdout,
        /^ustawiłoby statusLine w /
      )
      assert.match(
        cli(['config', 'attribution', 'off', ...pl], { env: box.env }).stdout,
        /^zaktualizowano .*settings\.json: przypisanie Claude Code/m
      )
      assert.match(cli(['config', 'attribution', ...pl], { env: box.env }).stdout, /: przypisanie autorstwa wyłączone/)
      assert.match(cli(['config', 'attribution'], { env: box.env }).stdout, /: attribution off/)
      assert.match(cli(['config', 'nope', ...pl], { env: box.env }).out, /użycie: agent-skills config attribution/)
    } finally {
      box.cleanup()
    }
  })
})
