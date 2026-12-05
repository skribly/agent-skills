/*
 * Tests of the spec skill's script (new, check, status, list of .tasks/specs/SPEC-<slug>.md) and of the project
 * skill's tasks-folders script, which writes the plans and specs READMEs once and keeps a team's own copy.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { writeTaskFolders } from '../skills/project/scripts/tasks-folders.mjs'
import { checkSpec, listSpecs, newSpec, parseSpec, setStatus, specPath } from '../skills/spec/scripts/spec.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'spec', 'scripts', 'spec.mjs')

const FILLED = `# Cart discounts

Status: draft
Plan: .tasks/plans/checkout.md task 2
Source: SHOP-42

## Goal

Discounts apply before tax.

## Scope

- In: cart totals
- Out: invoices

## Phases

### Phase 1: totals

- [x] apply discounts first: \`src/cart/totals.ts\`

Check: \`npm test -- totals\` -> 12 passed

### Phase 2: checkout page

- [ ] show the discount row: \`src/pages/checkout.tsx\`

Check: the checkout page shows the discount row at 390 px

## Done when

- [ ] a cart with a discount shows the lower tax
`

describe('spec skill', () => {
  it('writes a spec from the template with the README, and never overwrites it', () => {
    const box = sandbox()
    try {
      const file = newSpec(box.project, 'cart-discounts', {
        title: 'Cart discounts',
        plan: '.tasks/plans/checkout.md task 2'
      })
      assert.equal(file, specPath(box.project, 'cart-discounts'))
      const text = readFileSync(file, 'utf8')
      assert.match(text, /^# Cart discounts\n\nStatus: draft\nPlan: \.tasks\/plans\/checkout\.md task 2\n/)
      assert.ok(existsSync(path.join(box.project, '.tasks', 'specs', 'README.md')))
      assert.throws(() => newSpec(box.project, 'cart-discounts'), /exists/)
      assert.throws(() => newSpec(box.project, '../escape'), /kebab-case/)
      const fresh = checkSpec(text)
      assert.ok(fresh.problems.some((p) => /Check: line is still a placeholder/.test(p)))
      assert.throws(() => setStatus(box.project, 'cart-discounts', 'approved'), /not approved/)
    } finally {
      box.cleanup()
    }
  })

  it('parses phases and checks, and flags what an approved spec may not have', () => {
    const spec = parseSpec(FILLED)
    assert.equal(spec.status, 'draft')
    assert.deepEqual(
      spec.phases.map((p) => `${p.name}:${p.done}/${p.steps}:${Boolean(p.check)}`),
      ['Phase 1: totals:1/1:true', 'Phase 2: checkout page:0/1:true']
    )
    assert.deepEqual(checkSpec(FILLED).problems, [])
    const broken = FILLED.replace('Status: draft', 'Status: approved')
      .replace('Check: the checkout page shows the discount row at 390 px\n', '')
      .replace('## Done when', '## Done\n\n- In: <what>\n\n## Later')
    const problems = checkSpec(broken).problems
    assert.ok(problems.includes('Phase 2: checkout page: no Check: line'))
    assert.ok(problems.includes('missing section: ## Done when'))
    assert.ok(problems.some((p) => /placeholder left in a approved spec/.test(p)))
    assert.match(checkSpec('# x\n\nStatus: later\n').problems[0], /Status must be one of/)
  })

  it('sets the status, lists specs and runs from the command line', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, '.tasks', 'specs'), { recursive: true })
      writeFileSync(specPath(box.project, 'cart-discounts'), FILLED)
      setStatus(box.project, 'cart-discounts', 'approved')
      assert.match(readFileSync(specPath(box.project, 'cart-discounts'), 'utf8'), /^Status: approved$/m)
      assert.deepEqual(listSpecs(box.project), [
        { file: 'SPEC-cart-discounts.md', title: 'Cart discounts', status: 'approved', phases: 2, done: 1 }
      ])
      const run = (args) =>
        spawnSync(process.execPath, [SCRIPT, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
      const ok = run(['check', 'cart-discounts'])
      assert.equal(ok.status, 0, ok.stderr)
      assert.match(ok.stdout, /^ok: .*\(approved, 2 phase\(s\), each with a check\)/)
      assert.match(run(['list']).stdout, /approved 1\/2 phases {2}SPEC-cart-discounts\.md {2}Cart discounts/)
      assert.equal(run(['new', 'Bad Slug']).status, 1)
      assert.equal(run(['status', 'cart-discounts', 'later']).status, 1)
      assert.equal(run(['nothing']).status, 2)
    } finally {
      box.cleanup()
    }
  })
})

describe('project skill: task folders', () => {
  it('writes the plans and specs READMEs once and keeps an existing one', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, '.tasks', 'plans'), { recursive: true })
      writeFileSync(path.join(box.project, '.tasks', 'plans', 'README.md'), '# Our plans\n')
      writeFileSync(path.join(box.project, '.gitignore'), 'node_modules\n.tasks/\n')
      const { result, ignored } = writeTaskFolders(box.project)
      assert.deepEqual(
        result.map((r) => `${r.action} ${r.target}`),
        ['kept .tasks/plans/README.md', 'wrote .tasks/specs/README.md']
      )
      assert.equal(ignored, true)
      assert.equal(readFileSync(path.join(box.project, '.tasks', 'plans', 'README.md'), 'utf8'), '# Our plans\n')
      const specs = readFileSync(path.join(box.project, '.tasks', 'specs', 'README.md'), 'utf8')
      for (const word of ['SPEC-<slug>.md', 'draft', 'approved', 'done', 'archived', 'Plan:'])
        assert.ok(specs.includes(word), word)
    } finally {
      box.cleanup()
    }
  })
})
