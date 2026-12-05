/*
 * This file tests shared quality analysis and reporting scripts.
 * It covers stack detection, coverage, API, browser, load, performance, and localization checks.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { detectStack, formatStack } from '../shared/scripts/stack.mjs'
import { parseYaml } from '../shared/scripts/yaml-lite.mjs'
import {
  format as formatOpenapi,
  parseSpec,
  summarise as summariseOpenapi
} from '../skills/api-tests/scripts/openapi-map.mjs'
import {
  changedLines,
  parseCobertura,
  parseLcov,
  report as coverageReport
} from '../skills/backend-tests/scripts/changed-coverage.mjs'
import { match as matchSpecs, routeOf, tokensFor } from '../skills/e2e-tests/scripts/affected-specs.mjs'
import { condense as condensePw, format as formatPw } from '../skills/e2e-tests/scripts/pw-report.mjs'
import { compare, collect, parsePhpArray, parsePo, placeholders, usedKeys } from '../skills/i18n/scripts/i18n-check.mjs'
import { format as formatLoad, summarise as summariseLoad } from '../skills/load-test/scripts/load-summary.mjs'
import { condense as condensePsi, format as formatPsi, isLocal } from '../skills/pagespeed/scripts/psi.mjs'
import { analyse as analyseQueries, extract, shape } from '../skills/perf-backend/scripts/query-log.mjs'
import { fixture, git, initRepo, REPO, sandbox } from './helpers.mjs'

describe('shared: stack detection', () => {
  it('finds sub-projects with their commands, databases and migrations', () => {
    const box = sandbox()
    try {
      const p = box.project
      const write = (rel, text) => {
        mkdirSync(path.dirname(path.join(p, rel)), { recursive: true })
        writeFileSync(path.join(p, rel), text)
      }
      write(
        'backend/composer.json',
        JSON.stringify({
          require: { php: '^8.3', 'laravel/framework': '^11.0' },
          'require-dev': { 'pestphp/pest': '^3', 'laravel/pint': '^1' }
        })
      )
      write('backend/database/migrations/2026_01_01_000000_create_orders.php', '<?php')
      write('backend/.env.example', 'DB_CONNECTION=mysql\n')
      write(
        'frontend/package.json',
        JSON.stringify({
          scripts: { test: 'vitest', lint: 'eslint .', build: 'vite build' },
          devDependencies: { vitest: '^2', vite: '^6', '@playwright/test': '^1' },
          dependencies: { vue: '^3' }
        })
      )
      write('frontend/pnpm-lock.yaml', '')
      write('frontend/tsconfig.json', '{}')
      write('api/openapi.yaml', 'openapi: 3.0.0')
      write('.github/workflows/ci.yml', 'name: CI')
      write('docker-compose.yml', 'services:\n  db:\n    image: mysql:8.4\n')
      const s = detectStack(p)
      const backend = s.projects.find((x) => x.dir === 'backend')
      const frontend = s.projects.find((x) => x.dir === 'frontend')
      assert.deepEqual(backend.frameworks, ['Laravel'])
      assert.equal(backend.tests[0].command, 'cd backend && php artisan test')
      assert.ok(backend.lint.includes('cd backend && vendor/bin/pint --test'))
      assert.equal(frontend.tests[0].command, 'cd frontend && pnpm test')
      assert.equal(frontend.e2e[0].runner, 'playwright')
      assert.ok(frontend.typecheck.some((c) => c.includes('tsc --noEmit')))
      assert.deepEqual(s.databases, ['mysql'])
      assert.equal(s.migrations[0].framework, 'laravel')
      assert.deepEqual(s.apiSpecs, ['api/openapi.yaml'])
      assert.deepEqual(s.ci, ['.github/workflows/ci.yml'])
      assert.match(formatStack(s), /project backend\/: PHP · Laravel · composer · php \^8\.3/)
    } finally {
      box.cleanup()
    }
  })

  it('detects Django with pytest and poetry', () => {
    const box = sandbox()
    try {
      writeFileSync(
        path.join(box.project, 'pyproject.toml'),
        '[tool.poetry]\nname = "x"\n[tool.poetry.dependencies]\npython = "^3.12"\ndjango = "^5.1"\ndjangorestframework = "^3.15"\n[tool.poetry.group.dev.dependencies]\npytest-django = "^4"\nfactory-boy = "^3"\nruff = "^0.6"\n'
      )
      writeFileSync(path.join(box.project, 'poetry.lock'), '')
      writeFileSync(path.join(box.project, 'manage.py'), '')
      const [proj] = detectStack(box.project).projects
      assert.deepEqual(proj.frameworks, ['Django', 'DRF'])
      assert.equal(proj.tests[0].command, 'poetry run pytest')
      assert.ok(proj.libraries.includes('factory_boy'))
      assert.deepEqual(proj.lint, ['poetry run ruff check .'])
    } finally {
      box.cleanup()
    }
  })
})

describe('shared: yaml-lite', () => {
  it('parses block maps, sequences of maps, flow values, block scalars and comments', () => {
    const doc = parseYaml(
      'a: 1 # c\nb:\n  - name: x\n    tags: [one, "two"]\n  - plain\nc: |\n  line 1\n  line 2\nd: { k: v }\n"quoted key": \'it\'\'s\'\non:\n  push:\n    branches: [main]\n'
    )
    assert.deepEqual(doc, {
      a: 1,
      b: [{ name: 'x', tags: ['one', 'two'] }, 'plain'],
      c: 'line 1\nline 2',
      d: { k: 'v' },
      'quoted key': "it's",
      on: { push: { branches: ['main'] } }
    })
  })
})

describe('pagespeed: psi condenser', () => {
  it('turns a PSI response into metrics, field data and top opportunities', () => {
    const r = condensePsi(fixture('lighthouse.json'), { top: 3 })
    assert.equal(r.performance, 54)
    assert.deepEqual(
      r.metrics.map((m) => `${m.name} ${m.value}`),
      ['LCP 4.1 s', 'CLS 0.21', 'TBT 420 ms', 'FCP 2.0 s', 'SI 4.4 s']
    )
    assert.deepEqual(
      r.field.map((m) => `${m.name} ${m.value}`),
      ['LCP 3.9 s', 'INP 260 ms', 'CLS 0.19']
    )
    assert.equal(r.lcpElement, 'div.hero > img')
    assert.deepEqual(
      r.issues.map((i) => i.id),
      ['render-blocking-resources', 'unused-javascript', 'uses-responsive-images']
    )
    const text = formatPsi(r)
    assert.match(text, /mobile · https:\/\/shop\.example\.test\/ · performance 54\/100/)
    assert.match(text, /shop\.example\.test\/css\/app\.css \(600 ms, 79 KB\)/)
    assert.ok(text.length < 1500)
  })

  it('knows which URLs need local Lighthouse', () => {
    assert.equal(isLocal('http://localhost:3000/'), true)
    assert.equal(isLocal('http://192.168.1.20/'), true)
    assert.equal(isLocal('https://example.com/'), false)
  })
})

describe('backend-tests: changed-line coverage', () => {
  const diff =
    'diff --git a/app/cart.py b/app/cart.py\n--- a/app/cart.py\n+++ b/app/cart.py\n@@ -10,0 +11,3 @@\n+a\n+b\n+c\n@@ -40 +43 @@\n-x\n+y\n'

  it('reports uncovered changed lines from Cobertura and LCOV', () => {
    const changed = changedLines(diff)
    assert.deepEqual(changed.get('app/cart.py'), [11, 12, 13, 43])
    const xml =
      '<coverage><sources><source>/work/proj</source></sources><packages><package><classes><class filename="app/cart.py"><lines><line number="11" hits="1"/><line number="12" hits="0"/><line number="13" hits="0"/><line number="43" hits="3"/></lines></class></classes></package></packages></coverage>'
    const r = coverageReport(parseCobertura(xml), changed)
    assert.equal(r.percent, 50)
    assert.deepEqual(r.rows[0].uncovered, [12, 13])
    const lcov = 'SF:/work/proj/app/cart.py\nDA:11,0\nDA:12,0\nDA:13,1\nend_of_record\n'
    const r2 = coverageReport(parseLcov(lcov), changed)
    assert.deepEqual(r2.rows[0].uncovered, [11, 12])
  })
})

describe('api-tests: openapi map', () => {
  it('summarises a YAML spec to one line per operation', () => {
    const spec = parseSpec(
      'openapi: 3.0.3\ninfo:\n  title: Shop\n  version: "1.2"\nsecurity:\n  - bearer: []\npaths:\n  /orders:\n    get:\n      operationId: listOrders\n      parameters:\n        - { name: page, in: query }\n      responses:\n        "200": { description: ok }\n        "401": { description: no }\n    post:\n      requestBody:\n        content:\n          application/json:\n            schema: { $ref: "#/components/schemas/NewOrder" }\n      responses:\n        "201": { description: created }\n        "422": { description: invalid }\n  /health:\n    get:\n      security: []\n      responses:\n        "200": { description: ok }\ncomponents:\n  securitySchemes:\n    bearer: { type: http, scheme: bearer }\n'
    )
    const s = summariseOpenapi(spec)
    assert.equal(s.endpoints.length, 3)
    const text = formatOpenapi(s)
    assert.match(text, /^Shop 1\.2 \(OpenAPI 3\.0\.3\) · 3 operations/)
    assert.match(text, /GET {4}\/orders {2}listOrders {2}\[bearer\] params page:query -> 200,401/)
    assert.match(text, /POST {3}\/orders {2}\[bearer\] body NewOrder -> 201,422/)
    assert.match(text, /GET {4}\/health {2}\[public\]/)
    assert.equal(formatOpenapi(s, 'health').split('\n').length, 3)
  })
})

describe('e2e-tests', () => {
  it('condenses a Playwright JSON report', () => {
    const r = condensePw(fixture('playwright-report.json'), { cwd: '/work/shop/' })
    assert.deepEqual(r.stats, { passed: 12, failed: 1, flaky: 1, skipped: 2, durationS: 48 })
    const text = formatPw(r)
    assert.match(
      text,
      /- \[chromium\] checkout › applies a discount code {2}\(e2e\/checkout\.spec\.ts:14, failed at e2e\/checkout\.spec\.ts:22\)/
    )
    assert.match(text, /Received string: "100\.00"/)
    assert.match(text, /trace: test-results\/checkout-chromium\/trace\.zip/)
    assert.match(text, /FLAKY \(passed on retry\):\n- \[webkit\] checkout › shows the summary/)
    assert.doesNotMatch(text, /\u001b\[/)
  })

  it('maps changed files to specs', () => {
    assert.equal(routeOf('app/cart/page.tsx'), '/cart')
    assert.equal(routeOf('src/pages/blog/[slug].vue'), '/blog')
    assert.equal(routeOf('resources/views/orders/index.blade.php'), '/orders')
    assert.deepEqual(tokensFor('src/components/CheckoutButton.vue', '+ <button data-testid="pay-now">'), [
      'CheckoutButton',
      'checkout-button',
      'pay-now'
    ])
    const hits = matchSpecs(
      ['e2e/checkout.spec.ts', 'e2e/blog.spec.ts'],
      new Map([['src/components/CheckoutButton.vue', ['CheckoutButton', 'pay-now']]]),
      (f) => (f.includes('checkout') ? "await page.getByTestId('pay-now').click()" : 'blog')
    )
    assert.deepEqual([...hits.keys()], ['e2e/checkout.spec.ts'])
  })
})

describe('load-test: summary', () => {
  it('reads k6 summary export with thresholds and failing checks', () => {
    const r = summariseLoad(fixture('k6-summary.json'))
    const text = formatLoad(r)
    assert.match(text, /^k6: 1200 requests \(19\.8\/s\) · 20 VUs/)
    assert.match(text, /p95 613ms/)
    assert.match(text, /errors: 1\.67% · checks passed 98\.30%/)
    assert.match(text, /thresholds: 2 FAILED/)
    assert.match(text, /status 200: 20 failed \/ 1180 passed/)
  })

  it('reads k6 handleSummary data and autocannon output', () => {
    const r = summariseLoad({
      metrics: {
        http_req_duration: {
          values: { avg: 50, med: 40, 'p(90)': 80, 'p(95)': 90, max: 300 },
          thresholds: { 'p(95)<500': { ok: true } }
        },
        http_reqs: { values: { count: 10, rate: 1 } }
      }
    })
    assert.deepEqual(r.thresholds, [{ metric: 'http_req_duration', expr: 'p(95)<500', ok: true }])
    const a = summariseLoad({
      latency: { average: 12, p50: 10, p90: 20, p97_5: 30, p99: 40, max: 90 },
      requests: { average: 950, total: 9500 },
      errors: 0,
      timeouts: 0,
      non2xx: 95,
      connections: 20
    })
    assert.equal(a.errorRate, 0.01)
    assert.match(formatLoad(a), /p95 30ms \(p97\.5\)/)
  })
})

describe('perf-backend: query log', () => {
  it('groups query shapes and flags N+1 patterns', () => {
    const lines = Array.from(
      { length: 12 },
      (_, i) => `(0.002) SELECT "book"."id" FROM "book" WHERE "book"."author_id" = ${i}; args=(${i},)`
    )
    lines.push("(0.300) SELECT COUNT(*) FROM \"order\" WHERE status IN ('a', 'b')")
    const r = analyseQueries(extract(lines.join('\n')))
    assert.equal(r.total, 13)
    assert.equal(r.nPlusOne[0].count, 12)
    assert.equal(r.nPlusOne[0].shape, 'SELECT book.id FROM book WHERE book.author_id = ?')
    assert.equal(r.slowest[0].shape, 'SELECT COUNT(*) FROM order WHERE status IN (?+)')
    assert.equal(Math.round(r.totalMs), 324)
  })

  it('reads Laravel query log JSON and Postgres log lines', () => {
    const laravel = extract(
      JSON.stringify([{ query: 'select * from `users` where `id` = ?', bindings: [1], time: 0.5 }])
    )
    assert.deepEqual(laravel, [{ sql: 'select * from `users` where `id` = ?', ms: 0.5 }])
    const pg = extract('2026-10-29 LOG:  duration: 12.5 ms  statement: SELECT * FROM t WHERE id = $1')
    assert.equal(pg[0].ms, 12.5)
    assert.equal(shape(pg[0].sql), 'SELECT * FROM t WHERE id = ?')
  })
})

describe('i18n: catalogs', () => {
  it('finds missing keys, empty values and placeholder mismatches across formats', () => {
    const files = {
      'src/locales/en.json': JSON.stringify({ cart: { title: 'Cart', total: 'Total: {amount}', empty: 'Empty' } }),
      'src/locales/pl.json': JSON.stringify({
        cart: { title: 'Koszyk', total: 'Razem: {kwota}', empty: '' },
        extra: 'x'
      }),
      'lang/en/auth.php': "<?php return ['failed' => 'Wrong :attribute.', 'nested' => ['a' => 'A']];",
      'lang/pl/auth.php': "<?php return ['failed' => 'Błędny :attribute.'];",
      'locale/de/LC_MESSAGES/app.po': 'msgid "Hello"\nmsgstr "Hallo"\n'
    }
    const catalogs = collect(Object.keys(files), (f) => files[f])
    assert.deepEqual(Object.keys(catalogs).sort(), ['de', 'en', 'pl'])
    const r = compare(catalogs, 'en')
    const pl = r.report.find((l) => l.locale === 'pl')
    assert.deepEqual(pl.missing, ['auth.nested.a'])
    assert.deepEqual(pl.empty, ['cart.empty'])
    assert.deepEqual(pl.mismatch, ['cart.total'])
    assert.deepEqual(pl.extra, ['extra'])
  })

  it('parses PO, PHP arrays, placeholders and key usage', () => {
    assert.deepEqual(parsePo('msgid ""\nmsgstr ""\n\nmsgid "a"\nmsgstr ""\n"b"\n'), { a: 'b' })
    assert.deepEqual(parsePhpArray("<?php return ['x' => 'X', 'g' => ['y' => \"Y\"], 'z' => 'Z'];"), {
      x: 'X',
      'g.y': 'Y',
      z: 'Z'
    })
    assert.deepEqual(placeholders('Hi {name}, :count items, %s and {{ total }}'), [
      '%s',
      ':count',
      '{name}',
      '{{total}}'
    ])
    assert.deepEqual(
      [...usedKeys(["t('cart.title')", "__('auth.failed')", '$t("nav.home")', "t('plain')"])],
      ['cart.title', 'auth.failed', 'nav.home']
    )
  })
})

describe('scripts run as CLIs', () => {
  it('stack.mjs and openapi-map.mjs work from a skill folder', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      writeFileSync(path.join(box.project, 'go.mod'), 'module example.test/app\n\ngo 1.23\n')
      git(['add', '.'], { cwd: box.project, env: box.env })
      const r = spawnSync(process.execPath, [path.join(REPO, 'skills', 'backend-tests', 'scripts', 'stack.mjs')], {
        cwd: box.project,
        encoding: 'utf8'
      })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /project \(root\): Go · go 1\.23\n {2}tests: go test -> go test \.\/\.\.\./)
    } finally {
      box.cleanup()
    }
  })
})
