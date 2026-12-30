/*
 * Tests the scripts that read a change: diff-lines.mjs (fork point, untracked files, renames, argument reading),
 * diff-map.mjs of review, surface.mjs of refactor and blast-radius, hotspots.mjs of refactor, test-smells.mjs of the
 * test skills, code-patterns.mjs of security-audit and log-audit.mjs of observability, each run on a small repository
 * with a branch.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { changesOf, readArgs, targetsOf } from '../shared/scripts/diff-lines.mjs'
import { compare, surfaceOf } from '../shared/scripts/surface.mjs'
import { smells } from '../shared/scripts/test-smells.mjs'
import { audit } from '../skills/observability/scripts/log-audit.mjs'
import { shapeOf } from '../skills/refactor/scripts/hotspots.mjs'
import { kindOf, leftovers } from '../skills/review/scripts/diff-map.mjs'
import { scan } from '../skills/security-audit/scripts/code-patterns.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const script = (skill, name) => path.join(REPO, 'skills', skill, 'scripts', name)
const run = (file, args, { cwd, env }) => {
  const r = spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: 'utf8' })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}
const target = (file, text) => ({
  file,
  text,
  lines: text.split('\n').map((t, i) => ({ line: i + 1, text: t })),
  whole: true
})

const BASE = {
  'src/orders.mjs':
    'export function total(items) {\n  return items.length;\n}\nexport const discount = (sum) => sum;\n',
  'src/mail/receipt.mjs': "import { total } from '../orders.mjs';\nexport const receipt = (o) => total(o.items);\n",
  'test/orders.test.mjs':
    "import { total } from '../src/orders.mjs';\ntest('adds', () => {\n  assert.equal(total([1]), 1);\n});\n",
  'docs/total.md': 'total is a word here\n'
}

function repo(t) {
  const box = sandbox()
  t.after(box.cleanup)
  const at = { cwd: box.project, env: box.env }
  const put = (files) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(box.project, name)), { recursive: true })
      writeFileSync(path.join(box.project, name), text)
    }
  }
  initRepo(box.project, box.env)
  put(BASE)
  git(['add', '.'], at)
  git(['commit', '-qm', 'feat: orders'], at)
  git(['checkout', '-qb', 'change'], at)
  return { ...box, ...at, put }
}

describe('diff-lines', () => {
  it('collects committed, uncommitted and untracked lines since the fork point', (t) => {
    const r = repo(t)
    r.put({ 'src/new.mjs': 'export const a = 1;\n' })
    git(['add', '.'], r)
    git(['commit', '-qm', 'feat: new'], r)
    r.put({ 'src/orders.mjs': `${BASE['src/orders.mjs']}export const vat = 1;\n`, 'src/loose.mjs': 'let b;\n' })
    const change = changesOf(r.project, { base: 'main' })
    const files = Object.fromEntries(change.files.map((f) => [f.file, f.added.length]))
    assert.deepEqual(files, { 'src/loose.mjs': 1, 'src/new.mjs': 1, 'src/orders.mjs': 1 })
  })

  it('reads named files whole and a diff by its lines', (t) => {
    const r = repo(t)
    r.put({ 'src/orders.mjs': `${BASE['src/orders.mjs']}export const vat = 1;\n` })
    const keep = (f) => f.endsWith('.mjs')
    const diff = targetsOf({ cwd: r.project, paths: [], base: 'main', keep })
    assert.deepEqual(
      diff.targets.map((x) => [x.file, x.lines.map((l) => l.line)]),
      [['src/orders.mjs', [5]]]
    )
    const named = targetsOf({ cwd: r.project, paths: ['src/orders.mjs'], keep })
    assert.ok(named.targets[0].lines.length >= 5)
  })

  it('refuses an option without a value and one it does not know', () => {
    assert.throws(() => readArgs(['--base'], ['base']), /needs a value/)
    assert.throws(() => readArgs(['--nope'], ['base']), /unknown option --nope/)
  })
})

describe('diff-map', () => {
  it('names the kind of a file', () => {
    const kinds = {
      'db/migrations/001_add.sql': 'migration',
      'src/auth/login.ts': 'access',
      'src/billing/invoice.ts': 'money',
      '.github/workflows/ci.yml': 'delivery',
      'package.json': 'dependency',
      'package-lock.json': 'generated',
      'openapi.yaml': 'contract',
      'src/jobs/nightly.ts': 'async',
      'src/Button.tsx': 'ui',
      'src/sum.ts': 'code',
      'src/sum.test.ts': 'test',
      'README.md': 'docs'
    }
    for (const [file, kind] of Object.entries(kinds)) assert.equal(kindOf(file), kind, file)
  })

  it('finds what was left behind and lets a script print', () => {
    const rules = (file, text) => leftovers(file, [{ line: 1, text }]).map((l) => l.rule)
    assert.deepEqual(rules('src/a.js', "console.log('x')"), ['debug-output'])
    assert.deepEqual(rules('scripts/a.js', "console.log('x')"), [])
    assert.deepEqual(rules('src/a.test.js', "it.only('x', () => {})"), ['focused-test'])
    assert.deepEqual(rules('src/a.js', 'const todo = list.filter(Boolean);'), [])
  })

  it('prints the reading order and ends with 1 when something was left', (t) => {
    const r = repo(t)
    r.put({
      'src/orders.mjs': BASE['src/orders.mjs'].replace('items.length', 'items.size'),
      'src/auth/login.mjs': 'try { a(); } catch (e) {}\n'
    })
    const { code, out } = run(script('review', 'diff-map.mjs'), ['--base', 'main'], r)
    assert.equal(code, 1, out)
    assert.match(out, / 1\. access .*src\/auth\/login\.mjs/)
    assert.match(out, /src\/orders\.mjs {2}\(its test: test\/orders\.test\.mjs\)/)
    assert.match(out, /empty-catch/)
    assert.equal(run(script('review', 'diff-map.mjs'), ['--base', 'no-such-ref'], r).code, 2)
  })
})

describe('surface', () => {
  it('reads the public names of several languages', () => {
    const names = (file, text) => surfaceOf(file, text).map((s) => s.name)
    assert.deepEqual(
      names('a.ts', 'export interface Order {}\nexport async function pay(a: number) {}\nconst x = 1\n'),
      ['Order', 'pay']
    )
    assert.deepEqual(names('a.py', 'def pay(a):\n    pass\ndef _hidden():\n    pass\nclass Order:\n    pass\n'), [
      'pay',
      'Order'
    ])
    assert.deepEqual(names('a.go', 'func Pay(a int) error {\n}\nfunc hidden() {\n}\n'), ['Pay'])
  })

  it('tells removed, changed and moved apart', () => {
    const at = (file, text) => surfaceOf(file, text).map((s) => ({ ...s, file }))
    const before = at('a.mjs', 'export function a(x) {}\nexport function b() {}\nexport function c() {}\n')
    const after = [...at('a.mjs', 'export function a(x, y) {}\n'), ...at('d.mjs', 'export function c() {}\n')]
    const got = Object.fromEntries(compare(before, after).map((i) => [i.name, i.change]))
    assert.deepEqual(got, { a: 'changed', b: 'removed', c: 'moved' })
  })

  for (const skill of ['refactor', 'blast-radius'])
    it(`counts the uses that are left (${skill})`, (t) => {
      const r = repo(t)
      r.put({ 'src/orders.mjs': 'export function total(items, currency) {\n  return items.length;\n}\n' })
      const { code, out } = run(script(skill, 'surface.mjs'), ['--base', 'main'], r)
      assert.equal(code, 1, out)
      assert.match(out, /removed value discount .*uses elsewhere: 0/)
      assert.match(out, /changed function total .*\(items\) -> \(items, currency\).*src\/mail\/receipt\.mjs:1/)
      assert.doesNotMatch(out, /docs\/total\.md/)
    })

  it('is quiet when only the inside changed', (t) => {
    const r = repo(t)
    r.put({ 'src/orders.mjs': BASE['src/orders.mjs'].replace('items.length', 'items.size') })
    const { code, out } = run(script('refactor', 'surface.mjs'), ['--base', 'main'], r)
    assert.equal(code, 0, out)
    assert.match(out, /the public surface is unchanged/)
  })
})

describe('hotspots', () => {
  it('measures depth and the longest block', () => {
    const shape = shapeOf('function a() {\n  if (x) {\n    y();\n  }\n}\nconst b = 1;\n')
    assert.equal(shape.lines, 6)
    assert.equal(shape.deepest, 2)
  })

  it('ranks what changes often first and leaves tests out', (t) => {
    const r = repo(t)
    for (let i = 0; i < 3; i++) {
      r.put({ 'src/mail/receipt.mjs': `${BASE['src/mail/receipt.mjs']}export const n${i} = ${i};\n` })
      git(['commit', '-qam', `feat: ${i}`], r)
    }
    const { code, out } = run(script('refactor', 'hotspots.mjs'), ['--json'], r)
    assert.equal(code, 0, out)
    assert.ok(out.indexOf('receipt.mjs') < out.indexOf('orders.mjs'))
    assert.doesNotMatch(out, /orders\.test\.mjs/)
  })

  it('needs a git repository', (t) => {
    const r = repo(t)
    rmSync(path.join(r.project, '.git'), { recursive: true })
    assert.equal(run(script('refactor', 'hotspots.mjs'), [], r).code, 2)
  })
})

describe('test-smells', () => {
  const rules = (file, text) => smells(target(file, text)).map((s) => s.rule)

  it('finds a test without an assertion, a sleep and a skip', () => {
    const text =
      "test('a', async () => {\n  await new Promise((r) => setTimeout(r, 50));\n  run();\n});\ntest.skip('b', () => {});\n"
    const got = rules('a.test.mjs', text)
    for (const rule of ['no-assertion', 'sleep', 'skipped']) assert.ok(got.includes(rule), rule)
  })

  it('accepts a plain good test in JavaScript and Python', () => {
    assert.deepEqual(rules('a.test.mjs', "test('a', () => {\n  assert.equal(sum(1, 2), 3);\n});\n"), [])
    assert.deepEqual(rules('test_a.py', 'def test_a():\n    assert add(1, 2) == 3\n'), [])
  })

  it('reads the changed tests by default and one named folder on request', (t) => {
    const r = repo(t)
    r.put({ 'test/new.test.mjs': "test('b', () => {\n  run();\n});\n" })
    const changed = run(script('backend-tests', 'test-smells.mjs'), ['--base', 'main'], r)
    assert.equal(changed.code, 1, changed.out)
    assert.match(changed.out, /1 test file/)
    const named = run(script('e2e-tests', 'test-smells.mjs'), ['test/orders.test.mjs'], r)
    assert.equal(named.code, 0, named.out)
  })
})

describe('code-patterns', () => {
  const hits = (file, text) => scan(target(file, text)).map((h) => [h.rule, h.tainted])

  it('marks a line that names request data', () => {
    assert.deepEqual(hits('a.js', 'db.query(`SELECT * FROM t WHERE id = ${req.params.id}`);'), [
      ['sql-injection', true]
    ])
    assert.deepEqual(hits('a.js', 'db.query(`SELECT * FROM t WHERE id = ${id}`);'), [['sql-injection', false]])
  })

  it('accepts bound values, comments and guarded routes', () => {
    assert.deepEqual(hits('a.js', "db.query('SELECT * FROM t WHERE id = $1', [req.params.id]);"), [])
    assert.deepEqual(hits('a.js', '// db.query(`SELECT ${req.params.id}`)'), [])
    assert.deepEqual(hits('a.js', "app.post('/orders', requireUser, create);"), [])
    assert.deepEqual(hits('a.js', "app.post('/orders', create);"), [['route-without-check', true]])
  })
})

describe('log-audit', () => {
  const rules = (file, text) => audit(target(file, text)).findings.map((h) => h.rule)

  it('finds a whole request in a log and an error that disappears', () => {
    assert.ok(rules('src/a.js', "console.log('order', req.body);").includes('whole-object-in-log'))
    assert.ok(rules('src/a.js', 'try {\n  a();\n} catch (e) {}\n').includes('swallowed-error'))
  })

  it('accepts named fields with a constant message', () => {
    assert.deepEqual(rules('src/a.js', "logger.info({ orderId: order.id }, 'order_created');"), [])
  })
})
