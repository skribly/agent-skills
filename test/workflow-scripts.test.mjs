/*
 * This file tests the scripts of the improve, report and record-docs skills.
 * items.mjs numbers, closes and summarises the improve list in .tasks/improve.md and refuses an eleventh item;
 * report.mjs drafts the report from the spec's acceptance criteria with the changed files and never replaces a
 * report without --force; docs-page.mjs finds an existing page and names the missing parts and the missing link.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { readSpec } from '../skills/report/scripts/report.mjs'
import { REPO } from './helpers.mjs'

const script = (skill, name) => path.join(REPO, 'skills', skill, 'scripts', name)
const run = (file, args, cwd) => spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8' })
const temp = () => mkdtempSync(path.join(tmpdir(), 'workflow-'))
const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), text)
}

describe('improve items', () => {
  const items = script('improve', 'items.mjs')

  it('numbers, closes and summarises the items', () => {
    const dir = temp()
    assert.match(run(items, ['add', 'button too small', 'typo in footer'], dir).stdout, /2 item\(s\), 2 open/)
    assert.equal(run(items, ['next'], dir).stdout.trim(), '1. button too small')
    assert.equal(run(items, ['done', '1', 'min height 44 px'], dir).status, 0)
    run(items, ['noticed', 'footer link colour'], dir)
    assert.equal(run(items, ['next'], dir).stdout.trim(), '2. typo in footer')
    const summary = run(items, ['summary'], dir).stdout
    assert.match(summary, /^1\. done: button too small -> min height 44 px$/m)
    assert.match(summary, /^2\. open: typo in footer$/m)
    assert.match(summary, /^- footer link colour$/m)
    assert.match(
      readFileSync(path.join(dir, '.tasks/improve.md'), 'utf8'),
      /^1\. \[x\] button too small -> min height 44 px$/m
    )
  })

  it('refuses an eleventh item, an unknown item and an empty text', () => {
    const dir = temp()
    run(items, ['add', ...Array.from({ length: 10 }, (_, i) => `item ${i}`)], dir)
    assert.match(run(items, ['add', 'one more'], dir).stderr, /at most 10 items/)
    assert.match(run(items, ['done', '12', 'x'], dir).stderr, /no item 12/)
    assert.match(run(items, ['noticed', '  '], dir).stderr, /the text is empty/)
  })
})

describe('report draft', () => {
  const report = script('report', 'report.mjs')
  const SPEC =
    '# T1: Discounts\n\n## Goal\nx\n\n## Acceptance criteria\n- [ ] <observable, testable result>\n- [ ] the cart applies a discount\n- [x] totals | rounded\n\n## Risks\n- [ ] not a criterion\n'

  it('reads the criteria and the title of a spec', () => {
    assert.deepEqual(readSpec(SPEC), {
      title: 'T1: Discounts',
      criteria: [
        { text: 'the cart applies a discount', ticked: false },
        { text: 'totals | rounded', ticked: true }
      ]
    })
  })

  it('drafts the report with the changed files and keeps an existing one', () => {
    const dir = temp()
    spawnSync('git', ['init', '-q'], { cwd: dir })
    write(dir, '.tasks/T1/SPEC.md', SPEC)
    write(dir, 'src/cart.ts', 'export {}\n')
    const draft = run(report, ['draft', 'T1'], dir)
    assert.equal(draft.status, 0, draft.stderr)
    assert.match(draft.stdout, /^\| the cart applies a discount \| \? \| \? \| \? \|$/m)
    assert.match(draft.stdout, /^\| totals \\\| rounded \| \? \| \? \| pass\? \|$/m)
    assert.match(draft.stdout, /^changed \(2\): \.tasks\/T1\/SPEC\.md, src\/cart\.ts$/m)
    assert.equal(run(report, ['draft', 'T1', '--write'], dir).status, 0)
    assert.match(readFileSync(path.join(dir, '.tasks/T1/REPORT.md'), 'utf8'), /^# T1: Discounts$/m)
    assert.match(run(report, ['draft', 'T1', '--write'], dir).stderr, /exists; add --force/)
    assert.match(run(report, ['draft', '../x'], dir).stderr, /is not a task id/)
  })
})

describe('docs page', () => {
  const docs = script('record-docs', 'docs-page.mjs')

  it('finds a page and names what a page lacks', () => {
    const dir = temp()
    write(dir, '.docs/index.md', '# Docs\n\n- [Cart](cart/discounts.md)\n')
    write(
      dir,
      '.docs/cart/discounts.md',
      '# Discounts\n\nWhat it does: x\nHow it is built: y\nDecisions: z\nRun and test: npm test\nLimits: none\n'
    )
    write(dir, '.docs/cart/totals.md', '# Totals\n\nWhat it does: x\n')
    const found = run(docs, ['find', 'discount'], dir).stdout
    assert.match(found, /^docs: \.docs\/, index: \.docs\/index\.md$/m)
    assert.match(found, /^\.docs\/cart\/discounts\.md {2}# Discounts$/m)
    assert.equal(run(docs, ['check', '.docs/cart/discounts.md'], dir).status, 0)
    const missing = run(docs, ['check', '.docs/cart/totals.md'], dir)
    assert.equal(missing.status, 1)
    assert.match(missing.stdout, /no "How it is built" part/)
    assert.match(missing.stdout, /\.docs\/index\.md does not link cart\/totals\.md/)
    assert.match(run(docs, ['check', '../etc/x.md'], dir).stdout, /not a path inside the project/)
    assert.match(run(docs, ['find', 'x'], temp()).stdout, /no docs folder/)
  })
})
