/*
 * This file tests the Polish output of the project detection (shared/scripts/project.mjs, copied into the project
 * skill): the words in scripts/lang/<lang>.json next to both copies are copies of the CLI's cli/lang/<lang>/project.json
 * that `manifest --check` keeps equal, the same keys and placeholders in both languages, the detection lines, the
 * skipped reasons and the errors in Polish with --lang pl or AGENT_SKILLS_LANG=pl, English by default, and `--json`
 * always in English.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { SHARED_COPIES } from '../cli/lib/skills.mjs'
import { formatResult, updateProfile } from '../shared/scripts/project.mjs'
import { REPO, sandbox } from './helpers.mjs'

const read = (rel) => readFileSync(path.join(REPO, rel), 'utf8')
const holes = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const SCRIPT = path.join(REPO, 'skills/project/scripts/project.mjs')

function runScript(args, env = {}) {
  const clean = { ...process.env, ...env }
  if (!('AGENT_SKILLS_LANG' in env)) delete clean.AGENT_SKILLS_LANG
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: clean })
  return { status: r.status, out: r.stdout, err: r.stderr }
}

describe('project detection in Polish', () => {
  it('keeps the copies equal to the CLI words, with the same detect keys and placeholders', () => {
    for (const lang of ['en', 'pl']) {
      const source = `cli/lang/${lang}/project.json`
      for (const copy of [`shared/scripts/lang/${lang}.json`, `skills/project/scripts/lang/${lang}.json`]) {
        assert.ok(
          SHARED_COPIES.some(([s, copies]) => s === source && copies.includes(copy)),
          `${copy} is a checked copy`
        )
        assert.equal(read(copy), read(source))
      }
    }
    const en = JSON.parse(read('cli/lang/en/project.json'))
    const pl = JSON.parse(read('cli/lang/pl/project.json'))
    assert.deepEqual(Object.keys(pl).sort(), Object.keys(en).sort())
    for (const key of Object.keys(en)) assert.deepEqual(holes(pl[key]), holes(en[key]), key)
    assert.ok(Object.keys(en).some((k) => k.startsWith('detect.')))
  })

  it('prints the detection lines in Polish with --lang pl or AGENT_SKILLS_LANG=pl and in English by default', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"demo","scripts":{"test":"node --test"}}\n')
      const pl = runScript([box.project, '--dry-run', '--lang', 'pl'])
      assert.equal(pl.status, 0)
      assert.match(pl.out, /^\.skribly[\\/]project\.json: zostałby utworzony/)
      assert.match(pl.out, /^polecenia: /m)
      assert.match(pl.out, /^konwencje: /m)
      const env = runScript([box.project, '--dry-run'], { AGENT_SKILLS_LANG: 'pl' })
      assert.equal(env.out, pl.out)
      const en = runScript([box.project, '--dry-run'])
      assert.match(en.out, /^\.skribly[\\/]project\.json: would be created/)
      assert.match(en.out, /^commands: /m)
      assert.match(en.out, /^conventions: /m)
      const json = runScript([box.project, '--dry-run', '--json', '--lang', 'pl'])
      const strip = (text) => text.replace(/"updatedAt": "[^"]*"/g, '')
      assert.equal(strip(json.out), strip(runScript([box.project, '--dry-run', '--json']).out))
      assert.doesNotMatch(json.out, /zostałby/)
    } finally {
      box.cleanup()
    }
  })

  it('says skipped commands and branches and a broken profile in Polish', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"demo"}\n')
      mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
      const profile = path.join(box.project, '.skribly/project.json')
      writeFileSync(
        profile,
        '{"version":1,"name":"demo","commands":{"test":"cd ../x && npm test"},"conventions":{"defaultBranch":"-bad"}}\n'
      )
      const pl = runScript([box.project, '--dry-run', '--lang=pl'])
      assert.match(
        pl.out,
        /pominięto \(gałąź w \.skribly\/project\.json\) "conventions\.defaultBranch": nazwa gałęzi zaczyna się od myślnika/
      )
      assert.match(
        pl.out,
        /pominięto \(polecenie w \.skribly\/project\.json\) "commands\.test": jego folder "\.\.\/x" jest niebezpieczny: ścieżka ma segment "\.\."/
      )
      writeFileSync(profile, '{bad')
      const broken = runScript([box.project, '--lang', 'pl'])
      assert.equal(broken.status, 1)
      assert.match(
        broken.err,
        /^\.skribly\/project\.json nie jest poprawnym JSON-em \(.*\); popraw go ręcznie, niczego nie zapisano/
      )
      const unknown = runScript([box.project, '--lang', 'de'])
      assert.equal(unknown.status, 1)
      assert.match(unknown.err, /unknown language "de"/)
    } finally {
      box.cleanup()
    }
  })

  it('formats a result in the language it is given', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"demo"}\n')
      const r = updateProfile(box.project, { dryRun: true })
      assert.match(formatResult(r, box.project, 'pl'), /zostałby utworzony/)
      assert.match(formatResult(r, box.project), /would be created/)
    } finally {
      box.cleanup()
    }
  })
})
