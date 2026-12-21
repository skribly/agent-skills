/*
 * Tests the vet-dependency skill without a network: the registries and OSV.dev are answers handed to vet(). An invented
 * name, a malicious or missing version and a name the registry took over stop; a new, rare, deprecated or look-alike
 * package asks; a known one passes. Also: how names, manifests and .npmrc are read, and that a private scope is never
 * looked up.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { dependencies, oneSlip, parseSpec, privateScopes, vet } from '../skills/vet-dependency/scripts/vet.mjs'
import { git, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'vet-dependency', 'scripts', 'vet.mjs')
const NOW = Date.parse('2026-12-22T00:00:00Z')
const ago = (days) => new Date(NOW - days * 86400000).toISOString()

const npm = (over = {}, version = {}) => ({
  'dist-tags': { latest: '2.0.0' },
  time: { created: ago(2000), '1.0.0': ago(2000), '2.0.0': ago(100) },
  repository: { type: 'git', url: 'git+https://example.test/x.git' },
  versions: { '1.0.0': { license: 'MIT' }, '2.0.0': { license: 'MIT', ...version } },
  ...over
})
const answers = ({ doc, downloads = 500000, vulns = [] }) => {
  const asked = []
  const get = async (url, body) => {
    asked.push([url, body])
    if (url.includes('api.npmjs.org')) return { downloads }
    if (url.includes('osv.dev')) return { vulns }
    return doc
  }
  return { get, asked }
}
const judge = (name, given, more = {}) => vet({ name, ecosystem: 'npm', now: NOW, get: answers(given).get, ...more })

describe('vet-dependency: names', () => {
  it('splits a name and its version', () => {
    assert.deepEqual(parseSpec('zod'), { name: 'zod', version: null })
    assert.deepEqual(parseSpec('zod@4.0.0'), { name: 'zod', version: '4.0.0' })
    assert.deepEqual(parseSpec('@scope/x@1.0.0'), { name: '@scope/x', version: '1.0.0' })
    assert.deepEqual(parseSpec('django==5.2'), { name: 'django', version: '5.2' })
  })

  it('sees one slip between two names', () => {
    for (const [a, b] of [
      ['lodahs', 'lodash'],
      ['expres', 'express'],
      ['expresss', 'express'],
      ['crossenv', 'cross-env'],
      ['momentjs', 'moment'],
      ['reakt', 'react']
    ])
      assert.ok(oneSlip(a, b), `${a} ${b}`)
    for (const [a, b] of [
      ['react', 'react'],
      ['zod', 'zed'],
      ['axios', 'express'],
      ['vitest', 'vite']
    ])
      assert.ok(!oneSlip(a, b), `${a} ${b}`)
  })

  it('reads the added names of each manifest and leaves links out', () => {
    const pkg = {
      dependencies: { zod: '^4.0.0', own: 'workspace:*', local: 'file:../x', repo: 'user/repo' },
      devDependencies: { vite: '8.0.1' }
    }
    assert.deepEqual(dependencies('package.json', JSON.stringify(pkg)), [
      ['zod', null],
      ['vite', '8.0.1']
    ])
    assert.deepEqual(dependencies('requirements.txt', '# a\ndjango==5.2\nhttpx[http2]>=0.28\n-r other.txt\n'), [
      ['django', '5.2'],
      ['httpx', null]
    ])
    assert.deepEqual(dependencies('composer.json', '{"require":{"php":"^8.4","twig/twig":"^3.0"}}'), [
      ['twig/twig', null]
    ])
  })

  it('finds the scopes with their own registry and never returns a token', () => {
    const own = privateScopes(
      '@shop:registry=https://npm.shop.test/\n//npm.shop.test/:_authToken=abc\nregistry=https://registry.npmjs.org/\n'
    )
    assert.deepEqual(own, { scopes: ['@shop'], ownDefault: false })
    assert.equal(privateScopes('registry = https://npm.shop.test').ownDefault, true)
  })
})

describe('vet-dependency: verdicts', () => {
  it('passes an old, used, licensed package', async () => {
    const r = await judge('some-parser', { doc: npm() })
    assert.equal(r.verdict, 'ok', JSON.stringify(r))
    assert.deepEqual([r.version, r.facts.weeklyDownloads, r.facts.license], ['2.0.0', 500000, 'MIT'])
  })

  it('stops at an invented name and offers the known one', async () => {
    const r = await judge('expresss', { doc: null })
    assert.equal(r.verdict, 'stop')
    assert.match(r.stop[0], /does not exist .*did you mean express/)
    assert.match((await judge('react-smart-grid-pro', { doc: null })).stop[0], /invented or misspelt/)
  })

  it('stops at a missing version, a malicious one and a name the registry took over', async () => {
    assert.match((await judge('some-parser', { doc: npm() }, { version: '9.9.9' })).stop[0], /9\.9\.9 does not exist/)
    assert.match((await judge('some-parser', { doc: npm(), vulns: [{ id: 'MAL-2026-1' }] })).stop[0], /malicious/)
    const held = npm({
      description: 'security holding package',
      'dist-tags': { latest: '0.0.1-security' },
      versions: { '0.0.1-security': {} }
    })
    assert.match((await judge('some-parser', { doc: held })).stop[0], /took this name over/)
  })

  it('stops before any request at something that is not a package name', async () => {
    const { get, asked } = answers({ doc: npm() })
    assert.equal((await vet({ name: '../x', ecosystem: 'npm', get })).verdict, 'stop')
    assert.equal(asked.length, 0)
  })

  it('asks about a new, rare, deprecated package that runs a script and has no licence', async () => {
    const doc = npm(
      { time: { created: ago(10), '2.0.0': ago(1) }, repository: undefined },
      { license: undefined, deprecated: 'use y', scripts: { postinstall: 'node x.js' } }
    )
    const r = await judge('some-parser', { doc, downloads: 12 })
    assert.equal(r.verdict, 'ask')
    for (const re of [
      /first published 10 days ago/,
      /12 downloads/,
      /deprecated: use y/,
      /postinstall/,
      /no licence/,
      /no source repository/
    ])
      assert.ok(
        r.ask.some((x) => re.test(x)),
        `${re} in ${r.ask.join(' | ')}`
      )
  })

  it('asks about a fresh version, an advisory, a look-alike of an installed package and OSV.dev being away', async () => {
    const doc = npm({ time: { created: ago(2000), '2.0.0': ago(2) } })
    const r = await judge('my-tabel', { doc, downloads: 2000, vulns: [{ id: 'GHSA-1' }] }, { installed: ['my-table'] })
    for (const re of [/2 days old/, /1 known advisory/, /one slip away from my-table/])
      assert.ok(
        r.ask.some((x) => re.test(x)),
        `${re}`
      )
    const away = async (url) => {
      if (url.includes('osv.dev')) throw new Error('timeout')
      return url.includes('api.npmjs.org') ? { downloads: 500000 } : npm()
    }
    assert.match(
      (await vet({ name: 'some-parser', ecosystem: 'npm', now: NOW, get: away })).ask[0],
      /could not be read/
    )
  })

  it('reads PyPI and Packagist answers', async () => {
    const pypi = {
      info: { version: '1.0', license_expression: 'MIT', project_urls: { Source: 'https://github.com/x/y' } },
      releases: { '1.0': [{ upload_time_iso_8601: ago(500), packagetype: 'bdist_wheel' }] }
    }
    assert.equal((await judge('some-lib', { doc: pypi }, { ecosystem: 'pypi' })).verdict, 'ok')
    const packagist = {
      package: {
        time: ago(900),
        abandoned: 'x/new',
        repository: 'https://example.test',
        downloads: { monthly: 400000 },
        versions: { 'v1.2.0': { version: 'v1.2.0', time: ago(400), license: ['MIT'] } }
      }
    }
    assert.match((await judge('x/old', { doc: packagist }, { ecosystem: 'packagist' })).ask[0], /abandoned, use x\/new/)
  })
})

describe('vet-dependency: the script', () => {
  it('lists only what the change adds and does not look up a private scope', () => {
    const { project, env, cleanup } = sandbox()
    try {
      const file = path.join(project, 'package.json')
      writeFileSync(file, '{"dependencies":{"zod":"^4.0.0"}}')
      git(['init', '-q'], { cwd: project, env })
      git(['add', '.'], { cwd: project, env })
      git(['commit', '-qm', 'start'], { cwd: project, env })
      const run = () =>
        spawnSync(process.execPath, [SCRIPT, '--diff', '--json'], { cwd: project, env, encoding: 'utf8' })
      const none = run()
      assert.equal(none.status, 0)
      assert.match(none.stdout, /no dependency was added/)
      writeFileSync(path.join(project, '.npmrc'), '@shop:registry=https://npm.shop.test/\n')
      writeFileSync(file, '{"dependencies":{"zod":"^4.0.0","@shop/ui":"^1.0.0"}}')
      const added = run()
      assert.equal(added.status, 1, added.stderr)
      const [only, ...rest] = JSON.parse(added.stdout)
      assert.equal(rest.length, 0)
      assert.match(only.ask[0], /not looked up/)
    } finally {
      cleanup()
    }
  })
})
