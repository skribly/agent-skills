/*
 * Tests of the scripts of gate-convention (the rule checklist from AGENTS.md, nested AGENTS.md and the profile),
 * guide-tests (the map of tests by level and domain) and e2e-check (the browser tool and the app that already runs).
 */

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { describe, it } from 'node:test'
import { candidates, environment, portFromCommand, readConfig } from '../skills/e2e-check/scripts/e2e-env.mjs'
import { agentFiles, collect, rulesFromMarkdown } from '../skills/gate-convention/scripts/rules.mjs'
import { classify, levelScripts, mapTests } from '../skills/guide-tests/scripts/test-map.mjs'
import { sandbox } from './helpers.mjs'

const write = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), typeof text === 'string' ? text : JSON.stringify(text))
}

describe('gate-convention: rules', () => {
  it('takes bullets only from rule sections and skips code blocks', () => {
    const md = [
      '# App',
      '## Commands',
      '- npm test',
      '## Rules that differ',
      '- Routes reach the database through services.',
      '1. Never edit skills.json by hand.',
      '```',
      '- not a rule',
      '```',
      '## Folder map',
      '- src/ code'
    ].join('\n')
    assert.deepEqual(rulesFromMarkdown(md, 'AGENTS.md'), [
      { source: 'AGENTS.md:5', text: 'Routes reach the database through services.' },
      { source: 'AGENTS.md:6', text: 'Never edit skills.json by hand.' }
    ])
  })

  it('adds nested AGENTS.md above changed files, a real CLAUDE.md and the profile conventions', () => {
    const box = sandbox()
    try {
      const p = box.project
      write(p, 'AGENTS.md', '## Conventions\n- English identifiers.\n')
      write(p, 'packages/web/AGENTS.md', '## Rules\n- Components live in src/ui.\n')
      write(p, 'packages/api/AGENTS.md', '## Rules\n- Not reached.\n')
      write(p, 'CLAUDE.md', '@AGENTS.md\n')
      write(p, '.skribly/project.json', { conventions: { codeLanguage: 'en', notes: ['Prices in cents.'] } })
      assert.deepEqual(agentFiles(p, ['packages/web/src/ui/Button.tsx', '../outside/x']), [
        'AGENTS.md',
        'packages/web/AGENTS.md'
      ])
      const rules = collect(p, ['packages/web/src/ui/Button.tsx'])
      assert.deepEqual(
        rules.map((r) => `${r.id} ${r.source} ${r.text}`),
        [
          'R1 AGENTS.md:2 English identifiers.',
          'R2 packages/web/AGENTS.md:2 Components live in src/ui.',
          'R3 .skribly/project.json conventions.codeLanguage codeLanguage: en',
          'R4 .skribly/project.json conventions.notes[0] Prices in cents.'
        ]
      )
      write(p, 'CLAUDE.md', '## Style\n- Tabs, not spaces.\n')
      assert.ok(collect(p).some((r) => r.source === 'CLAUDE.md:2'))
    } finally {
      box.cleanup()
    }
  })
})

describe('guide-tests: test map', () => {
  it('classifies level and domain from folders and names', () => {
    assert.deepEqual(classify('tests/cart/total.test.ts'), {
      file: 'tests/cart/total.test.ts',
      level: 'unit',
      domain: 'cart',
      colocated: false
    })
    assert.equal(classify('tests/unit/cart/total.test.ts').domain, 'cart')
    assert.equal(classify('tests/cart/total.int.test.ts').level, 'integration')
    assert.equal(classify('tests/Feature/Billing/InvoiceTest.php').level, 'integration')
    assert.equal(classify('e2e/checkout.spec.ts').level, 'e2e')
    assert.equal(classify('tests/cart/flow.e2e.ts').level, 'e2e')
    assert.equal(classify('src/auth/login.test.ts').domain, 'auth')
    assert.equal(classify('src/auth/login.test.ts').colocated, true)
    assert.equal(classify('tests/fixtures/cart.json'), null)
    assert.equal(classify('test/fixtures/app/test/cart.test.js'), null, 'a test file inside fixtures is data')
    assert.equal(classify('src/auth/login.ts'), null)
  })

  it('maps a project and finds the script for each level', () => {
    const box = sandbox()
    try {
      const p = box.project
      write(p, 'package.json', {
        scripts: { test: 'vitest run', 'test:integration': 'vitest -c int', 'test:e2e': 'playwright test', print: 'x' }
      })
      for (const f of ['tests/cart/a.test.ts', 'tests/cart/b.int.test.ts', 'tests/auth/c.test.ts', 'e2e/flow.spec.ts'])
        write(p, f, '')
      write(p, 'node_modules/x/y.test.js', '')
      const map = mapTests(p)
      assert.equal(map.total, 4)
      assert.deepEqual(map.levels, { unit: 2, integration: 1, e2e: 1 })
      assert.deepEqual(map.domains.cart, { unit: 1, integration: 1, e2e: 0 })
      assert.equal(map.layout, 'tests folder')
      const scripts = levelScripts(p)
      assert.deepEqual(Object.keys(scripts).sort(), ['e2e', 'integration', 'unit'])
      assert.ok(!JSON.stringify(scripts).includes('print'))
      assert.deepEqual(map.missing, {})
    } finally {
      box.cleanup()
    }
  })

  it('finds the switch of each level in PHP, Python and Go, and names the one to add', () => {
    const box = sandbox()
    try {
      const p = box.project
      write(
        p,
        'phpunit.xml',
        '<phpunit><testsuites><testsuite name="Unit"></testsuite><testsuite name="Feature"></testsuite></testsuites></phpunit>'
      )
      write(p, 'composer.json', { scripts: { 'test:e2e': 'dusk' } })
      write(p, 'pyproject.toml', '[tool.pytest.ini_options]\nmarkers = ["integration: needs the database"]\n')
      write(p, 'store/cart_test.go', '//go:build integration\n\npackage store\n')
      const s = levelScripts(p, ['store/cart_test.go'])
      assert.deepEqual(s.unit, ['vendor/bin/phpunit --testsuite Unit'])
      assert.deepEqual(s.integration, [
        'pytest -m integration',
        'vendor/bin/phpunit --testsuite Feature',
        'go test -tags integration ./...'
      ])
      assert.deepEqual(s.e2e, ['composer run test:e2e (dusk)'])
      const go = sandbox()
      try {
        write(go.project, 'go.mod', 'module x\n')
        write(go.project, 'cart_test.go', 'package x\n')
        assert.match(
          mapTests(go.project).missing.integration,
          /^put \/\/go:build integration on the integration test files/
        )
      } finally {
        go.cleanup()
      }
    } finally {
      box.cleanup()
    }
  })
})

describe('e2e-check: environment', () => {
  it('reads the Playwright config and the dev port, and keeps only local URLs', () => {
    assert.deepEqual(
      readConfig(
        "export default { use: { baseURL: 'http://localhost:5173', headless: false }, webServer: { command: 'npm run dev' } }"
      ),
      { baseURL: 'http://localhost:5173', webServer: true, reuse: false, headed: true }
    )
    assert.equal(readConfig('webServer: { reuseExistingServer: !process.env.CI }').reuse, true)
    assert.equal(portFromCommand('vite --port 4100'), 4100)
    assert.equal(portFromCommand('PORT=8081 node server.js'), 8081)
    assert.equal(portFromCommand('next dev'), null)
    const list = candidates({ url: 'https://example.test', baseURL: 'http://localhost:5173', devPort: 5173 })
    assert.equal(list[0].port, 5173)
    assert.ok(list.every((c) => c.url.includes('localhost')))
  })

  it('finds the app that already answers and warns about a second copy and a visible window', async () => {
    const box = sandbox()
    const server = net.createServer((s) => s.end())
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const port = server.address().port
      write(box.project, 'package.json', {
        devDependencies: { '@playwright/test': '1.0.0' },
        scripts: { 'test:e2e': 'x' }
      })
      write(
        box.project,
        'playwright.config.ts',
        `export default { use: { baseURL: 'http://localhost:${port}', headless: false }, webServer: { command: 'npm run dev' } }`
      )
      const env = await environment(box.project)
      assert.equal(env.playwright, true)
      assert.equal(env.running[0], `http://localhost:${port}`)
      assert.equal(env.warnings.length, 2)
      assert.deepEqual(env.scripts, ['test:e2e'])
    } finally {
      server.close()
      box.cleanup()
    }
  })
})
