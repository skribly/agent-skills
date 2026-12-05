/*
 * Tests of the design-review skill script: the fails-review list and the section 12 rows are read live from
 * design.md, and the scan flags emoji icons, cool gradients, glass, stock hosts, missing alt and page-rule gaps.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  coolGradient,
  readRules,
  readTerms,
  rowLabel,
  scan,
  scanText
} from '../skills/design-review/scripts/design-review.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'design-review', 'scripts', 'design-review.mjs')
const DESIGN = [
  '### 10.5 A style',
  '',
  '- **Fails review:** a centred hero; purple and blue gradients; emoji used as icons.',
  '- **Process.** Other.',
  '',
  '## 12. Checklist',
  '',
  '| # | Area | Rule | Checked by |',
  '| --- | --- | --- | --- |',
  '| 1 | Kit | Same commit | CI |',
  '| 2 | Header | One \\| pipe | Snapshot |',
  ''
].join('\n')
const rules = (f, text, opts) => scanText(text, f, opts).map((x) => x.rule)
const GOOD_PAGE =
  '<html lang="en"><head><title>Docs | Skribly docs</title><meta name="description" content="A description that is long enough to pass the fifty character floor of the rule."><link rel="canonical" href="/"><meta name="theme-color" content="#fff"><meta property="og:image" content="/a.png"><meta name="twitter:card" content="summary"><script type="application/ld+json">{}</script></head><body><a href="#content">Skip</a><header></header><nav></nav><main id="content"><h1>Hi</h1></main><footer></footer></body></html>'

describe('design-review script', () => {
  it('reads the fails list and the table rows live, including an escaped pipe', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'design.md'), DESIGN)
      const r = readRules(dir)
      assert.deepEqual(r.fails, ['a centred hero', 'purple and blue gradients', 'emoji used as icons'])
      assert.deepEqual(
        r.rows.map((x) => x.n),
        [1, 2]
      )
      assert.equal(r.rows[1].rule, 'One | pipe')
      const out = spawnSync(process.execPath, [SCRIPT, 'rules'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(out.status, 0, out.stderr)
      assert.match(out.stdout, /2\. Header: One \| pipe/)
    } finally {
      box.cleanup()
    }
  })

  it('judges gradient hues', () => {
    assert.ok(coolGradient('135deg, #6a5acd, #1e90ff'))
    assert.ok(coolGradient('to right, purple, white'))
    assert.ok(!coolGradient('90deg, #f5ecd9, #e0a526'))
    assert.ok(!coolGradient('#222, #444'))
  })

  it('flags the style failures with their rule names', () => {
    assert.deepEqual(rules('a.astro', '<p>Ship it 🚀</p>'), ['emoji used as icons'])
    assert.deepEqual(rules('a.css', '.h { background: linear-gradient(120deg, #7c3aed, #2563eb); }'), [
      'purple and blue gradients'
    ])
    assert.deepEqual(rules('a.css', '.g { backdrop-filter: blur(8px); }'), ['glass effects as decoration'])
    assert.deepEqual(rules('a.astro', '<img src="https://images.unsplash.com/x" alt="">'), ['stock illustrations'])
    assert.deepEqual(rules('a.astro', '<img src="/a.png">'), ['row Accessibility'])
    assert.deepEqual(rules('a.astro', '<script src="https://cdn.example.test/a.js"></script>'), ['row Analytics'])
    assert.deepEqual(rules('a.astro', '<p>The billing desk runs on 10.0.0.1</p>'), ['row Wording'])
    assert.deepEqual(rules('a.astro', '<p>The Billing Desk runs on 10.0.0.1</p>', { terms: ['billing desk'] }), [
      'row Wording',
      'row Wording'
    ])
    assert.deepEqual(rules('a.astro', '<p>The billing desks</p>', { terms: ['billing desk'] }), [])
    assert.deepEqual(rules('a.css', '.h { background: linear-gradient(120deg, #f5ecd9, #e0a526); }'), [])
  })

  it('checks the page rules only for a full page and passes a good one', () => {
    assert.deepEqual(scanText(GOOD_PAGE, 'index.html', { page: true }), [])
    const bad = scanText(
      '<html><head><title>Docs</title></head><body><h1>a</h1><h1>b</h1></body></html>',
      'index.html',
      { page: true }
    ).map((x) => x.rule)
    assert.ok(
      bad.includes('row Skip link and landmarks') &&
        bad.includes('row Titles') &&
        bad.includes('row Meta') &&
        bad.includes('row hreflang')
    )
    assert.deepEqual(scanText('<h1>a</h1>', 'part.astro', { page: false }), [])
  })

  it('scans a folder and exits 1 on a fail, 0 when clean', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'design.md'), DESIGN)
      writeFileSync(path.join(box.project, 'good.html'), GOOD_PAGE)
      assert.equal(scan([box.project]).filter((f) => f.file.endsWith('good.html')).length, 0)
      const clean = spawnSync(process.execPath, [SCRIPT, 'scan', 'good.html'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(clean.status, 0, clean.stdout + clean.stderr)
      assert.match(clean.stdout, /Manual/)
      writeFileSync(path.join(box.project, 'bad.css'), '.a { backdrop-filter: blur(2px); }')
      const dirty = spawnSync(process.execPath, [SCRIPT, 'scan', 'bad.css'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(dirty.status, 1)
      assert.match(dirty.stdout, /FAIL bad\.css:1 glass effects/)
    } finally {
      box.cleanup()
    }
  })

  it('reads the project terms from .skribly/wording.json and names a hit by position only', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
      writeFileSync(path.join(box.project, '.skribly', 'wording.json'), JSON.stringify({ terms: ['old name'] }))
      writeFileSync(path.join(box.project, 'page.astro'), '<p>Built by Old Name.</p>')
      const out = spawnSync(process.execPath, [SCRIPT, 'scan', 'page.astro'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(out.status, 1)
      assert.match(out.stdout, /FAIL page\.astro:1 row Wording: names forbidden term #1 of the project list/)
      assert.doesNotMatch(out.stdout, /old name/i)
      assert.deepEqual(readTerms(undefined, box.project), ['old name'])
      assert.throws(() => readTerms(path.join(box.project, 'missing.json')), /no terms file/)
    } finally {
      box.cleanup()
    }
  })

  it('does not take a copyright sign, trademark sign or arrow for an emoji', () => {
    assert.deepEqual(rules('a.astro', '<p>© 2026 Skribly. All rights reserved ™ ®</p>'), [])
    assert.deepEqual(rules('a.astro', '<a href="/">Next →</a> <span>a ↔ b</span>'), [])
    assert.deepEqual(rules('a.astro', '<p>Ship it ❤️</p>'), ['emoji used as icons'])
  })

  it('maps a finding to its row by area name, and scans clean without a plan', () => {
    assert.equal(rowLabel('row Accessibility', [{ n: 15, area: 'Accessibility' }]), 'row 15 Accessibility')
    assert.equal(rowLabel('row Accessibility', undefined), 'row Accessibility')
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'good.html'), GOOD_PAGE)
      const clean = spawnSync(process.execPath, [SCRIPT, 'scan', 'good.html'], { cwd: box.project, encoding: 'utf8' })
      assert.equal(clean.status, 0, clean.stdout + clean.stderr)
      assert.match(clean.stdout, /Manual list skipped/)
    } finally {
      box.cleanup()
    }
  })
})
