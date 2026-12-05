/*
 * This file tests standalone scripts for test output, audits, SEO analysis, and repository mapping.
 * It verifies exported helpers and command line behavior with fixtures and temporary repositories.
 * Token-shaped values are assembled at runtime so the repository never contains one.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { analyse } from '../skills/commit/scripts/convention.mjs'
import { tree } from '../skills/project-docs/scripts/repo-map.mjs'
import {
  composerPackages,
  npmPackages,
  osvAudit,
  parseNpmAudit,
  yarnPackages
} from '../skills/security-audit/scripts/deps.mjs'
import { addedLines, entropy, scanLines } from '../skills/security-audit/scripts/secrets.mjs'
import { analyseHtml, robotsVerdict } from '../skills/seo-audit/scripts/seo.mjs'
import { relatedTests, stem } from '../skills/test-loop/scripts/related.mjs'
import { squeeze } from '../skills/test-loop/scripts/squeeze.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

describe('test-loop: squeeze', () => {
  it('keeps counts, failing blocks and locations from jest output', () => {
    const log = [
      'PASS src/a.test.ts',
      'FAIL src/cart.test.ts',
      '  ● cart › applies discount',
      '',
      '    expect(received).toBe(expected)',
      '    Expected: 120',
      '    Received: 100',
      '      at Object.<anonymous> (src/cart.test.ts:57:21)',
      ...Array.from({ length: 200 }, (_, i) => `noise line ${i}`),
      'Tests:       1 failed, 41 passed, 42 total'
    ].join('\n')
    const out = squeeze(log, { exitCode: 1, cwd: '' })
    assert.match(out, /summary: Tests:\s+1 failed, 41 passed, 42 total/)
    assert.match(out, /● cart › applies discount/)
    assert.match(out, /Received: 100/)
    assert.match(out, /locations: .*src\/cart\.test\.ts:57/)
    assert.match(out, /exit: 1$/)
    assert.ok(out.split('\n').length < 25, 'output stays small')
    assert.doesNotMatch(out, /noise line 150/)
  })

  it('handles pytest and eslint output, and shortens absolute paths', () => {
    const pytest =
      'tests/test_cart.py F.\n\n=================================== FAILURES ===\nE       assert 100 == 120\nFAILED tests/test_cart.py::test_discount - assert 100 == 120\n========== 1 failed, 1 passed in 0.12s =========='
    const out = squeeze(pytest, { cwd: '' })
    assert.match(out, /1 failed, 1 passed in 0\.12s/)
    assert.match(out, /FAILED tests\/test_cart\.py::test_discount/)
    const eslint =
      "/work/app/src/a.js\n  3:7  error  'x' is assigned a value but never used  no-unused-vars\n\n✖ 1 problem (1 error, 0 warnings)"
    const lint = squeeze(eslint, { cwd: '/work/app' })
    assert.match(lint, /^summary: ✖ 1 problem/)
    assert.match(lint, /\nsrc\/a\.js\n {2}3:7 {2}error/)
  })

  it('runs a command and keeps its exit code', () => {
    const box = sandbox()
    try {
      const failing = path.join(box.dir, 'fail with space.js')
      writeFileSync(failing, 'console.error("Error: boom at src/x.js:3:1"); process.exit(3);\n')
      const script = path.join(REPO, 'skills', 'test-loop', 'scripts', 'squeeze.mjs')
      const r = spawnSync(process.execPath, [script, '--', process.execPath, failing], { encoding: 'utf8' })
      assert.equal(r.status, 3, r.stdout + r.stderr)
      assert.match(r.stdout, /Error: boom/)
      assert.match(r.stdout, /exit: 3/)
    } finally {
      box.cleanup()
    }
  })
})

describe('test-loop: related tests', () => {
  it('maps sources to likely tests by name and proximity', () => {
    const all = [
      'src/cart.ts',
      'src/cart.test.ts',
      'legacy/cart.spec.js',
      'src/util/index.ts',
      'src/util/util.test.ts',
      'app/Cart.php',
      'tests/CartTest.php',
      'pkg/test_cart.py'
    ]
    const map = relatedTests(['src/cart.ts', 'src/util/index.ts', 'app/Cart.php', 'README.md'], all)
    assert.deepEqual(map['src/cart.ts'][0], 'src/cart.test.ts')
    assert.ok(map['src/cart.ts'].includes('legacy/cart.spec.js'))
    assert.deepEqual(map['src/util/index.ts'], ['src/util/util.test.ts'])
    assert.deepEqual(map['app/Cart.php'], ['tests/CartTest.php'])
    assert.equal(map['README.md'], undefined)
    assert.equal(stem('pkg/test_cart.py'), 'cart')
  })
})

describe('commit: convention', () => {
  it('detects conventional commits with ticket scope, preferring the user', () => {
    const mine = 'me@example.test'
    const commits = [
      ...[
        'fix(482): keep cart total',
        'feat(470): add filter',
        'fix(455): footer gap',
        'chore(460): bump deps',
        'feat(461): export csv'
      ].map((subject) => ({ email: mine, subject, body: '' })),
      { email: 'other@example.test', subject: 'Update stuff.', body: 'Co-Authored-By: Bot <bot@example.test>' }
    ]
    const r = analyse(commits, mine)
    assert.equal(r.basis, 'yours')
    assert.equal(r.style, 'conventional')
    assert.equal(r.template, '{type}({id}): {summary}')
    assert.equal(r.lowercase, true)
    assert.equal(r.language, 'English')
  })

  it('detects ticket-prefixed free style and Polish', () => {
    const commits = [
      '#204 - Poprawka koszyka',
      '#205 - Dodano filtr',
      '#206 - Naprawa stopki',
      '#207 - Zmiana menu',
      '#208 - Usunięto baner'
    ].map((subject) => ({ email: 'x@example.test', subject, body: '' }))
    const r = analyse(commits, '')
    assert.equal(r.style, 'free')
    assert.match(r.template, /^#\{id\} - \{summary\}$/)
    assert.equal(r.language, 'Polish')
  })

  it('reads a real repository', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      writeFileSync(path.join(box.project, 'a'), '1')
      git(['add', '.'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'feat: first'], { cwd: box.project, env: box.env })
      const r = spawnSync(process.execPath, [path.join(REPO, 'skills', 'commit', 'scripts', 'convention.mjs')], {
        cwd: box.project,
        env: box.env,
        encoding: 'utf8'
      })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /Commits analysed: 1/)
    } finally {
      box.cleanup()
    }
  })
})

describe('security-audit: secrets', () => {
  const gh = ['gh', 'p_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('')
  const aws = ['AK', 'IA', 'Q3EXAMPLE7KEYZ42'].join('')
  const apiKey = ['Zx81Lq0pTr5V', 'b2Nm7Kc4Hd9Wy'].join('')

  it('finds known token formats and masks them', () => {
    const findings = scanLines('config.js', [
      { line: 1, text: `const token = "${gh}";` },
      { line: 2, text: `aws_access_key_id = ${aws}` },
      { line: 3, text: 'password = "changeme"' },
      { line: 4, text: `const k = "${gh}"; // agent-skills: allow-secret` },
      { line: 5, text: 'DATABASE_URL=postgres://app:S3cr3tPassw0rd@db.example.test/app' },
      { line: 6, text: `api_key: "${apiKey}"` }
    ])
    assert.deepEqual(
      findings.map((f) => [f.line, f.rule]),
      [
        [1, 'github-token'],
        [2, 'aws-access-key'],
        [5, 'url-credentials'],
        [6, 'generic-secret']
      ]
    )
    for (const f of findings)
      assert.ok(!f.value.includes(gh) && !f.value.includes('S3cr3tPassw0rd'), 'values are masked')
    assert.ok(entropy('aaaaaaaa') < entropy('Zx81Lq0pTr5Vb2Nm'))
  })

  it('parses added lines from a unified diff', () => {
    const diff = 'diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,3 @@\n keep\n-old\n+new one\n+second\n'
    assert.deepEqual(addedLines(diff).get('x.js'), [
      { line: 2, text: 'new one' },
      { line: 3, text: 'second' }
    ])
  })

  it('scans a repository diff end to end and fails on a real-looking key', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      writeFileSync(path.join(box.project, 'app.js'), 'export const x = 1;\n')
      git(['add', '.'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      writeFileSync(path.join(box.project, 'app.js'), `export const x = 1;\nexport const token = "${gh}";\n`)
      const r = spawnSync(process.execPath, [path.join(REPO, 'skills', 'security-audit', 'scripts', 'secrets.mjs')], {
        cwd: box.project,
        env: box.env,
        encoding: 'utf8'
      })
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.match(r.stdout, /critical\s+app\.js:2\s+github-token\s+ghp_…\(40 chars\)/)
    } finally {
      box.cleanup()
    }
  })
})

describe('security-audit: dependencies', () => {
  it('reads lockfiles', () => {
    const lock = {
      packages: {
        '': { dependencies: { lodash: '^4' } },
        'node_modules/lodash': { version: '4.17.20' },
        'node_modules/minimist': { version: '1.2.0', dev: true }
      }
    }
    assert.deepEqual(npmPackages(lock), [
      { name: 'lodash', version: '4.17.20', dev: false, direct: true },
      { name: 'minimist', version: '1.2.0', dev: true, direct: false }
    ])
    const v1 =
      '"lodash@^4.17.0", lodash@^4.17.20:\n  version "4.17.20"\n  resolved "x"\n\n"@babel/core@^7.0.0":\n  version "7.24.0"\n'
    assert.deepEqual(yarnPackages(v1), [
      { name: 'lodash', version: '4.17.20' },
      { name: '@babel/core', version: '7.24.0' }
    ])
    const berry = '__metadata:\n  version: 8\n\n"lodash@npm:^4.17.21":\n  version: 4.17.21\n'
    assert.deepEqual(yarnPackages(berry), [{ name: 'lodash', version: '4.17.21' }])
    assert.deepEqual(
      composerPackages({ packages: [{ name: 'guzzlehttp/guzzle', version: 'v7.8.0' }], 'packages-dev': [] }),
      [{ name: 'guzzlehttp/guzzle', version: '7.8.0', dev: false }]
    )
  })

  it('parses npm audit JSON', () => {
    const json = {
      vulnerabilities: {
        lodash: {
          name: 'lodash',
          severity: 'high',
          isDirect: true,
          range: '<4.17.21',
          via: [{ source: 1, title: 'Prototype pollution', url: 'https://github.com/advisories/GHSA-xxxx-yyyy-zzzz' }],
          fixAvailable: { name: 'lodash', version: '4.17.21', isSemVerMajor: false }
        }
      }
    }
    assert.deepEqual(parseNpmAudit(json), [
      {
        name: 'lodash',
        version: '<4.17.21',
        severity: 'high',
        fixed: 'lodash@4.17.21',
        ids: ['GHSA-xxxx-yyyy-zzzz'],
        title: 'Prototype pollution',
        direct: true
      }
    ])
  })

  it('queries OSV in batches and summarises', async () => {
    const fetchImpl = async (url, init) => {
      if (String(url).endsWith('/querybatch')) {
        const { queries } = JSON.parse(init.body)
        return new Response(
          JSON.stringify({
            results: queries.map((q) => (q.package.name === 'lodash' ? { vulns: [{ id: 'GHSA-test-0001' }] } : {}))
          })
        )
      }
      return new Response(
        JSON.stringify({
          id: 'GHSA-test-0001',
          summary: 'Prototype pollution',
          database_specific: { severity: 'HIGH' },
          affected: [{ package: { name: 'lodash' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }]
        })
      )
    }
    const result = await osvAudit(
      [
        { name: 'lodash', version: '4.17.20', direct: true },
        { name: 'left-pad', version: '1.3.0' }
      ],
      'npm',
      fetchImpl
    )
    assert.deepEqual(result, [
      {
        name: 'lodash',
        version: '4.17.20',
        severity: 'high',
        fixed: '4.17.21',
        ids: ['GHSA-test-0001'],
        title: 'Prototype pollution',
        direct: true,
        dev: undefined
      }
    ])
  })
})

describe('seo-audit', () => {
  it('checks head tags, headings, images and structured data', () => {
    const html = `<!doctype html><html lang="pl"><head>
      <title>Shoes - Example Shop</title>
      <meta name="description" content="Short">
      <meta name="robots" content="noindex">
      <link rel="canonical" href="https://shop.example.test/shoes">
      <script src="/app.js"></script>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Shoe"}</script>
      <script type="application/ld+json">{broken</script>
    </head><body><h1>Shoes</h1><h3>Skipped level</h3><img src="/a.jpg"><a href="/x">x</a><a href="#">y</a></body></html>`
    const checks = analyseHtml(html, 'https://shop.example.test/shoes')
    const get = (item) =>
      checks
        .filter((c) => c.item === item)
        .map((c) => `${c.level} ${c.message}`)
        .join(' | ')
    assert.match(get('lang'), /PASS pl/)
    assert.match(get('title'), /WARN 20 chars/)
    assert.match(get('description'), /WARN 5 chars/)
    assert.match(get('robots'), /FAIL meta robots "noindex"/)
    assert.match(get('canonical'), /PASS https:\/\/shop\.example\.test\/shoes/)
    assert.match(get('headings'), /H1->H3/)
    assert.match(get('img-alt'), /1\/1 without alt/)
    assert.match(get('structured-data'), /PASS block 1: Product/)
    assert.match(get('structured-data'), /FAIL block 2 is not valid JSON/)
    assert.match(get('render-blocking'), /1 blocking script/)
    assert.match(get('links'), /1 without a real href/)
  })

  it('applies robots.txt rules with longest match', () => {
    const txt =
      'User-agent: *\nDisallow: /admin\nAllow: /admin/public\nSitemap: https://shop.example.test/sitemap.xml\n'
    assert.deepEqual(robotsVerdict(txt, '/admin/users'), {
      allowed: false,
      rule: 'Disallow: /admin',
      sitemaps: ['https://shop.example.test/sitemap.xml']
    })
    assert.equal(robotsVerdict(txt, '/admin/public/x').allowed, true)
    assert.equal(robotsVerdict(txt, '/shoes').allowed, true)
  })
})

describe('project-docs: repo map', () => {
  it('builds a compact tree with file counts', () => {
    const lines = tree(['src/a.ts', 'src/lib/b.ts', 'node_modules/x/index.js', 'README.md'])
    assert.deepEqual(lines, ['src/ (2)', '  lib/ (1)', 'README.md'])
  })

  it('runs on a directory', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, 'src'))
      writeFileSync(
        path.join(box.project, 'package.json'),
        JSON.stringify({ name: 'demo', scripts: { test: 'node --test' } })
      )
      writeFileSync(path.join(box.project, 'src', 'index.js'), '')
      const r = spawnSync(
        process.execPath,
        [path.join(REPO, 'skills', 'project-docs', 'scripts', 'repo-map.mjs'), box.project],
        { encoding: 'utf8', env: box.env }
      )
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /package\.json: demo/)
      assert.match(r.stdout, /entry points: src\/index\.js/)
    } finally {
      box.cleanup()
    }
  })
})
