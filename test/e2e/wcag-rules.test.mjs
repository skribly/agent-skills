/*
 * The shared WCAG 2.2 rules in a real browser: every page of skills/wcag-audit/rules/fixtures gives exactly the
 * selectors of expected.json, the page is left as it was (focus and scroll), and axe.mjs prints the same findings on a
 * page whose Content-Security-Policy allows no script. This repository keeps no browser dependency, so the suite looks
 * for Playwright and axe-core in the project, in global npm and beside the file PLAYWRIGHT names (the index.mjs of
 * playwright or playwright-core); without them it is skipped and says so.
 */

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { collectPage, runSkriblyWcagRules } from '../../skills/wcag-audit/rules/index.mjs'
import { loadAxeSource, loadPlaywright } from '../../skills/wcag-audit/scripts/axe.mjs'
import { REPO, sandbox } from '../helpers.mjs'

const FIXTURES = path.join(REPO, 'skills', 'wcag-audit', 'rules', 'fixtures')
const SCRIPT = path.join(REPO, 'skills', 'wcag-audit', 'scripts', 'axe.mjs')
const expected = JSON.parse(readFileSync(path.join(FIXTURES, 'expected.json'), 'utf8'))
const beside = process.env.PLAYWRIGHT ? [createRequire(path.resolve(process.env.PLAYWRIGHT))] : undefined
const chromium = await loadPlaywright(beside)
const axeSource = loadAxeSource(beside)
const named = (list) => Object.fromEntries(list.map((f) => [f.ruleId, f.occurrences.map((o) => o.selector)]))

describe('shared WCAG rules in Chromium', { skip: chromium ? false : 'Playwright was not found' }, () => {
  let browser

  before(async () => {
    browser = await chromium.launch({ headless: true })
  })

  after(() => browser?.close())

  for (const [name, { viewport, findings, needsReview }] of Object.entries(expected)) {
    it(`finds on ${name} what expected.json says`, async () => {
      const page = await browser.newPage({ viewport })
      await page.goto(pathToFileURL(path.join(FIXTURES, name)).href)
      const result = runSkriblyWcagRules(await page.evaluate(collectPage, {}))
      await page.close()
      assert.deepEqual(named(result.findings), findings)
      assert.deepEqual(named(result.needsReview), needsReview)
    })
  }

  it('puts the focus and the scroll position back, and types and clicks nothing', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.goto(pathToFileURL(path.join(FIXTURES, 'focus-obscured.html')).href)
    await page.evaluate(() => {
      globalThis.pressed = 0
      for (const type of ['click', 'keydown', 'input', 'change'])
        addEventListener(type, () => globalThis.pressed++, true)
      document.getElementById('behind-glass').focus({ preventScroll: true })
      scrollTo({ top: 900, behavior: 'instant' })
    })
    const result = await page.evaluate(collectPage, {})
    const state = await page.evaluate(() => [document.activeElement.id, scrollY, globalThis.pressed])
    await page.close()
    assert.ok(result.coverage.walked > 3)
    assert.deepEqual(state, ['behind-glass', 900, 0])
  })

  it('reports only the audited part and leaves the focus alone when asked', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.goto(pathToFileURL(path.join(FIXTURES, 'target-size.html')).href)
    const result = await page.evaluate(collectPage, { selector: 'nav', walkFocus: false })
    await page.close()
    assert.deepEqual(named(runSkriblyWcagRules(result).findings), {
      'skribly.target-size-minimum': ['#nav-one', '#nav-two']
    })
    assert.deepEqual([result.coverage, result.walk], [{ targets: 2, tabStops: 2, walked: 0 }, []])
  })
})

describe('axe.mjs', { skip: chromium && axeSource ? false : 'Playwright and axe-core were not found' }, () => {
  const box = sandbox()
  let server

  before(async () => {
    server = createServer((request, response) => {
      const name = path.basename(new URL(request.url, 'http://localhost').pathname)
      if (!Object.hasOwn(expected, name)) return response.writeHead(404).end()
      const policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'"
      response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': policy })
      return response.end(readFileSync(path.join(FIXTURES, name)))
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  })

  after(() => {
    server?.close()
    box.cleanup()
  })

  const audit = (name, ...args) =>
    new Promise((resolve) => {
      const cwd = process.env.PLAYWRIGHT ? path.dirname(path.resolve(process.env.PLAYWRIGHT)) : REPO
      const url = `http://127.0.0.1:${server.address().port}/${name}`
      const child = spawn(process.execPath, [SCRIPT, url, '--wait', '0', ...args], { cwd, env: box.env })
      let out = ''
      child.stdout.on('data', (chunk) => (out += chunk))
      child.stderr.on('data', (chunk) => (out += chunk))
      child.on('close', (code) => resolve({ code, out }))
    })

  it('runs axe-core and the shared rules under a strict Content-Security-Policy', async () => {
    const { code, out } = await audit('target-size.html', '--json')
    assert.equal(code, 1, out)
    const report = JSON.parse(out)
    assert.ok(report.violations.some((v) => v.id === 'target-size'))
    assert.deepEqual(named(report.skribly.findings), expected['target-size.html'].findings)
    assert.deepEqual(named(report.skribly.needsReview), expected['target-size.html'].needsReview)
  })

  it('exits 1 for a finding only the shared rules see, and 0 with --axe-only', async () => {
    const both = await audit('focus-order.html')
    assert.equal(both.code, 1, both.out)
    assert.match(both.out, /skribly\.focus-order-visual-jump \[2\.4\.3\]/)
    const axeOnly = await audit('focus-order.html', '--axe-only')
    assert.equal(axeOnly.code, 0, axeOnly.out)
    assert.doesNotMatch(axeOnly.out, /skribly/i)
  })

  it('exits 0 on a page without findings', async () => {
    const { code, out } = await audit('clean.html')
    assert.equal(code, 0, out)
    assert.match(out, /Skribly rules [\d.]+: 0 findings, 0 to review, focus walked over 5 of 5 tab stops/)
  })
})
