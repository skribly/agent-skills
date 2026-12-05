/*
 * Tests of the official vendor skills that `init` and `agent-skills vendors` recommend by detected dependency
 * (cli/lib/vendor-skills.mjs): npm, composer, Python and marker-file signals, a licence on every entry, the install
 * command (a scanned `agent-skills install` or `npx skills add` for a repository too large to clone), nothing
 * installed by either command, and the same lines in Polish with --lang pl.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { VENDOR_SKILLS, vendorSkills } from '../cli/lib/vendor-skills.mjs'
import { cli, sandbox } from './helpers.mjs'

const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), typeof text === 'string' ? text : JSON.stringify(text))
}

describe('vendor skills', () => {
  it('every entry names a repository, a licence and at least one signal', () => {
    const ids = new Set()
    for (const v of VENDOR_SKILLS) {
      assert.ok(!ids.has(v.id), `${v.id} twice`)
      ids.add(v.id)
      assert.match(v.repo, /^[\w.-]+\/[\w.-]+$/)
      assert.ok(v.licence, `${v.id} has no licence`)
      assert.ok(v.npm || v.composer || v.pypi || v.files || v.pubspec, `${v.id} has no signal`)
    }
  })

  it('finds vendor skills from npm, composer, Python and marker files', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'app')
      write(dir, 'package.json', { dependencies: { next: '16.3.0', '@prisma/client': '6.0.0' } })
      write(dir, 'composer.json', { require: { 'laravel/framework': '^12.0' } })
      write(dir, 'requirements.txt', 'stripe==11.0\nmongoengine==0.29\n')
      write(dir, 'infra/main.tf', 'terraform {}\n')
      const list = vendorSkills(dir, { targets: ['claude', 'codex'] })
      assert.deepEqual(
        list.map((v) => [v.id, v.because]),
        [
          ['nextjs', 'next'],
          ['laravel', 'laravel/framework'],
          ['terraform', 'infra/main.tf'],
          ['prisma', '@prisma/client'],
          ['stripe', 'stripe']
        ],
        'mongoengine is not pymongo'
      )
      const by = Object.fromEntries(list.map((v) => [v.id, v]))
      assert.equal(by.nextjs.install, 'npx skills add vercel/next.js --skill next-dev-loop')
      assert.equal(by.prisma.install, 'agent-skills install prisma/skills --target claude,codex --scope project')
      assert.match(by.laravel.install, /^composer require laravel\/boost --dev/)
      assert.match(by.terraform.notes, /MPL-2\.0/)
    } finally {
      box.cleanup()
    }
  })

  it('names the official Hono and NestJS skills for a server on either', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'api')
      write(dir, 'package.json', { dependencies: { hono: '^4.9.0', '@nestjs/core': '^11.0.0' } })
      const by = Object.fromEntries(vendorSkills(dir, { targets: ['claude'] }).map((v) => [v.id, v]))
      assert.equal(by.hono.install, 'agent-skills install honojs/skills --target claude --scope project')
      assert.equal(by.nestjs.install, 'agent-skills install nestjs/agent-skills --target claude --scope project')
      assert.equal(by.hono.licence, 'MIT')
    } finally {
      box.cleanup()
    }
  })

  it('agent-skills vendors and init name them and install nothing', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.dir, 'shop')
      write(dir, 'package.json', { dependencies: { stripe: '^17.0.0' } })
      const r = cli(['vendors', '--project', dir], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /^Stripe: https:\/\/github\.com\/stripe\/ai · MIT · found stripe$/m)
      assert.match(r.stdout, /^ {2}agent-skills install stripe\/ai --target all --scope project$/m)
      const json = JSON.parse(cli(['vendors', '--project', dir, '--json'], { env: box.env }).stdout)
      assert.equal(json[0].licence, 'MIT')
      const init = cli(['init', '--project', dir, '--agents', 'claude'], { env: box.env })
      assert.equal(init.code, 0, init.out)
      assert.match(init.stdout, /^Vendor skills \(not installed; .*\): Stripe stripe\/ai \(MIT\)$/m)
      assert.match(init.stdout, /^ {2}install: agent-skills install stripe\/ai --target claude --scope project$/m)
      assert.ok(!existsSync(path.join(dir, '.claude', 'skills', 'stripe')))
      const none = cli(['vendors', '--project', box.dir], { env: box.env })
      assert.match(none.stdout, /^No vendor skills for the stack of /)
      const pl = cli(['vendors', '--project', dir, '--lang', 'pl'], { env: box.env })
      assert.match(pl.stdout, /^Oficjalne skille dostawców dla .* \(nic nie zainstalowano; /m)
      assert.match(pl.stdout, /^Stripe: https:\/\/github\.com\/stripe\/ai · MIT · wykryto stripe$/m)
      const plInit = cli(['init', '--project', dir, '--agents', 'claude', '--lang', 'pl'], { env: box.env })
      assert.match(plInit.stdout, /^Skille dostawców \(niezainstalowane; .*\): Stripe stripe\/ai \(MIT\)$/m)
      assert.match(plInit.stdout, /^ {2}instalacja: agent-skills install stripe\/ai /m)
    } finally {
      box.cleanup()
    }
  })
})
