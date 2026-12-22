/*
 * Tests the prove-tests skill: the parts that sort files, read hunks and take one out again, and whole proofs in small
 * git repositories. A test that checks the change is proved, one that passes without it is not, a hunk no test touches
 * is named, a red start is inconclusive, and the repository is byte for byte the same afterwards, also when a changed
 * file lies in a folder the copy would link, or when a link leads out of the copy.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { failureKind, kindOf, parseHunks, placeIn, trivial, without } from '../skills/prove-tests/scripts/prove.mjs'
import { git, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'prove-tests', 'scripts', 'prove.mjs')

function repository(files) {
  const box = sandbox()
  const put = (name, text) => {
    mkdirSync(path.dirname(path.join(box.project, name)), { recursive: true })
    writeFileSync(path.join(box.project, name), text)
  }
  for (const [name, text] of Object.entries(files)) put(name, text)
  const g = (...args) => git(args, { cwd: box.project, env: box.env })
  g('init', '-q')
  g('add', '.')
  g('commit', '-qm', 'start')
  const prove = (...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
    return { code: r.status, out: `${r.stdout}${r.stderr}` }
  }
  return { ...box, put, git: g, prove }
}

const PRICE = 'export const price = (n) => n\n'
const CHANGED = 'export const price = (n, code) => (code === "TEN" ? n * 0.9 : n)\n'
const testOf = (line) =>
  `import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { price } from '../src/price.mjs'\ntest('price', () => { ${line} })\n`
const RUN = ['--', 'node', '--test', 'test/price.test.mjs']

describe('prove-tests: the parts', () => {
  it('sorts tests, source and files no test can notice', () => {
    for (const f of [
      'test/a.mjs',
      'src/a.test.ts',
      'src/a.spec.tsx',
      'app/tests/test_cart.py',
      'spec/cart_spec.rb',
      'src/CartTest.java',
      'cart_test.go',
      'vitest.config.ts'
    ])
      assert.equal(kindOf(f), 'test', f)
    for (const f of ['src/a.ts', 'src/latest.ts', 'app/contest.py', 'package.json', 'src/testing-library.ts'])
      assert.equal(kindOf(f), 'source', f)
    for (const f of ['README.md', 'package-lock.json', 'logo.svg']) assert.equal(kindOf(f), 'silent', f)
  })

  it('takes a changed, an added and a deleted hunk out again', () => {
    const now = 'a\nB\nc\nnew\nd\n'
    const diff = '--- a/x\n+++ b/x\n@@ -2 +2 @@\n-b\n+B\n@@ -3,0 +4 @@\n+new\n@@ -5 +5,0 @@\n-gone\n'
    const [changed, added, deleted] = parseHunks(diff)
    assert.equal(without(now, changed), 'a\nb\nc\nnew\nd\n')
    assert.equal(without(now, added), 'a\nB\nc\nd\n')
    assert.equal(without(now, deleted), 'a\nB\nc\nnew\nd\ngone\n')
  })

  it('knows comments and blank lines, and a failed check from a missing name', () => {
    assert.ok(trivial(['  // why', '', ' * more', '# note']))
    assert.ok(!trivial(['  // why', 'x()', '']))
    assert.ok(!trivial(['#[derive(Debug)]']))
    assert.equal(failureKind('AssertionError [ERR_ASSERTION]: 1 !== 2'), 'assertion')
    assert.equal(failureKind("SyntaxError: The requested module does not provide an export named 'x'"), 'load')
    assert.equal(failureKind('Segmentation fault'), 'other')
  })
})

describe('prove-tests: whole proofs', () => {
  it('proves a test that fails without the change and leaves the repository alone', () => {
    const r = repository({ 'src/price.mjs': PRICE, 'test/price.test.mjs': testOf('assert.equal(price(100), 100)') })
    try {
      r.put('src/price.mjs', CHANGED)
      r.put('test/price.test.mjs', testOf('assert.equal(price(100, "TEN"), 90)'))
      const before = r.git('status', '--porcelain')
      const { code, out } = r.prove(...RUN)
      assert.equal(code, 0, out)
      assert.match(out, /with the change +pass/)
      assert.match(out, /without the change +fail/)
      assert.match(out, /^proved: red without the change$/m)
      assert.equal(r.git('status', '--porcelain'), before)
      assert.equal(readFileSync(path.join(r.project, 'src/price.mjs'), 'utf8'), CHANGED)
    } finally {
      r.cleanup()
    }
  })

  it('says not proved when the test passes without the change', () => {
    const r = repository({ 'src/price.mjs': PRICE, 'test/price.test.mjs': testOf('assert.ok(true)') })
    try {
      r.put('src/price.mjs', CHANGED)
      r.put('test/price.test.mjs', testOf('assert.equal(typeof price(100, "TEN"), "number")'))
      const { code, out } = r.prove(...RUN)
      assert.equal(code, 1, out)
      assert.match(out, /^not proved: the tests pass without the change/m)
    } finally {
      r.cleanup()
    }
  })

  it('names the hunk no test notices with --each, also for committed work on a branch', () => {
    const start = 'export const a = () => 1\n\n// gap\n\nexport const b = () => 1\n'
    const line = 'assert.equal(m.a(), 2)'
    const suite = `import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport * as m from '../src/m.mjs'\ntest('m', () => { ${line} })\n`
    const r = repository({ 'src/m.mjs': start })
    try {
      r.git('checkout', '-qb', 'feature')
      r.put('src/m.mjs', 'export const a = () => 2\n\n// other gap\n\nexport const b = () => 2\n')
      r.put('test/m.test.mjs', suite)
      r.git('add', '.')
      r.git('commit', '-qm', 'change')
      const { code, out } = r.prove('--each', '--json', '--', 'node', '--test', 'test/m.test.mjs')
      assert.equal(code, 1, out)
      const json = JSON.parse(out)
      assert.equal(json.verdict, 'proved')
      assert.deepEqual(json.hunks, [
        { where: 'src/m.mjs:1', noticed: true },
        { where: 'src/m.mjs:5', noticed: false }
      ])
    } finally {
      r.cleanup()
    }
  })

  it('is inconclusive when the tests are red with the change, or when no source changed', () => {
    const r = repository({ 'src/price.mjs': PRICE, 'test/price.test.mjs': testOf('assert.ok(true)') })
    try {
      r.put('README.md', 'words\n')
      assert.match(r.prove(...RUN).out, /inconclusive: no source file changed/)
      r.put('src/price.mjs', CHANGED)
      r.put('test/price.test.mjs', testOf('assert.equal(price(1), 5)'))
      const { code, out } = r.prove(...RUN)
      assert.equal(code, 3, out)
      assert.match(out, /inconclusive: the tests fail with the change in place/)
    } finally {
      r.cleanup()
    }
  })

  it('takes the change out of a workspace package too, not only out of its copy in node_modules', () => {
    const r = repository({
      '.gitignore': 'node_modules\n',
      'packages/price/package.json': '{"name":"@shop/price","type":"module","exports":"./index.mjs"}\n',
      'packages/price/index.mjs': PRICE,
      'test/price.test.mjs': testOf('assert.ok(true)').replace('../src/price.mjs', '@shop/price')
    })
    try {
      mkdirSync(path.join(r.project, 'node_modules', '@shop'), { recursive: true })
      symlinkSync(
        path.join(r.project, 'packages', 'price'),
        path.join(r.project, 'node_modules', '@shop', 'price'),
        'junction'
      )
      r.put('packages/price/index.mjs', CHANGED)
      r.put(
        'test/price.test.mjs',
        testOf('assert.equal(price(100, "TEN"), 90)').replace('../src/price.mjs', '@shop/price')
      )
      const { code, out } = r.prove(...RUN)
      assert.equal(code, 0, out)
      assert.match(out, /^proved/m)
      rmSync(path.join(r.project, 'node_modules'), { recursive: true })
    } finally {
      r.cleanup()
    }
  })

  it('never writes through a linked folder: a changed file under vendor is put back in the copy only', () => {
    const r = repository({
      'vendor/lib.mjs': 'export const rate = 1\n',
      'src/price.mjs': PRICE,
      'test/price.test.mjs': testOf('assert.ok(true)')
    })
    try {
      r.put('.gitignore', 'vendor\n')
      r.git('rm', '-rq', '--cached', 'vendor')
      r.put('vendor/lib.mjs', 'export const rate = 2 // mine\n')
      r.put('src/price.mjs', CHANGED)
      r.put('test/price.test.mjs', testOf('assert.equal(price(100, "TEN"), 90)'))
      const { code, out } = r.prove('--each', ...RUN)
      assert.equal(code, 0, out)
      assert.equal(readFileSync(path.join(r.project, 'vendor/lib.mjs'), 'utf8'), 'export const rate = 2 // mine\n')
      rmSync(path.join(r.project, 'vendor/lib.mjs'))
      r.put('vendor/other.mjs', 'export {}\n')
      assert.equal(r.prove(...RUN).code, 0)
      assert.ok(!existsSync(path.join(r.project, 'vendor/lib.mjs')))
    } finally {
      r.cleanup()
    }
  })

  it('refuses to write when a link leads out of the copy', () => {
    const r = repository({ 'src/price.mjs': PRICE })
    const outside = path.join(r.dir, 'outside')
    const copy = path.join(r.dir, 'copy')
    try {
      mkdirSync(outside)
      mkdirSync(path.join(copy, 'src'), { recursive: true })
      writeFileSync(path.join(outside, 'price.mjs'), 'mine\n')
      symlinkSync(outside, path.join(copy, 'linked'), 'junction')
      assert.throws(() => placeIn(copy, 'linked/price.mjs'), /leads out of the temporary copy/)
      assert.throws(() => placeIn(copy, 'linked/new/deep.mjs'), /leads out/)
      assert.throws(() => placeIn(copy, '../outside/price.mjs'), /leads out/)
      assert.equal(placeIn(copy, 'src/new/price.mjs'), path.join(copy, 'src', 'new', 'price.mjs'))
      r.put('src/price.mjs', CHANGED)
      const swap = `const fs = require('fs'); fs.rmSync('src', { recursive: true }); fs.symlinkSync(${JSON.stringify(outside)}, 'src', 'junction')`
      const { code, out } = r.prove('--', 'node', '-e', swap)
      assert.equal(code, 3, out)
      assert.match(out, /leads out of the temporary copy/)
      assert.equal(readFileSync(path.join(outside, 'price.mjs'), 'utf8'), 'mine\n')
      assert.equal(readFileSync(path.join(r.project, 'src/price.mjs'), 'utf8'), CHANGED)
    } finally {
      r.cleanup()
    }
  })

  it('refuses a missing command, an unknown option, a path outside and a revision that looks like an option', () => {
    const r = repository({ 'src/price.mjs': PRICE })
    try {
      assert.equal(r.prove().code, 2)
      assert.equal(r.prove('--nope', '--', 'node').code, 2)
      assert.equal(r.prove('--with', '../x', '--', 'node').code, 2)
      r.put('src/price.mjs', CHANGED)
      assert.equal(r.prove('--base', '-x', '--', 'node', '--version').code, 3)
    } finally {
      r.cleanup()
    }
  })
})
