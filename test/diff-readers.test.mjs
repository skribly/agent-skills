/*
 * Tests the scripts that read a change: diff-lines.mjs (fork point, untracked files, renames, argument reading),
 * diff-map.mjs of review, surface.mjs of refactor and blast-radius, hotspots.mjs of refactor, test-smells.mjs of the
 * test skills, code-patterns.mjs of security-audit and log-audit.mjs of observability, each run on a small repository
 * with a branch.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  changesOf,
  codeOf,
  json,
  numbered,
  parseDiff,
  readArgs,
  shown,
  targetsOf,
  unquote
} from '../shared/scripts/diff-lines.mjs'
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

describe('diff-lines against a repository that hides a change', () => {
  const evil = 'db.query(`SELECT * FROM t WHERE id = ${req.params.id}`);\n'
  const scanChange = (r) => run(script('security-audit', 'code-patterns.mjs'), ['--base', 'main'], r)

  it('reads lines that .gitattributes calls binary or sends through a converter', (t) => {
    const r = repo(t)
    r.put({ '.gitattributes': '*.mjs -diff\n*.js diff=quiet\n', 'src/b.js': 'let b;\n' })
    git(['config', 'diff.quiet.textconv', 'true'], r)
    git(['add', '.'], r)
    git(['commit', '-qm', 'chore: attributes'], r)
    r.put({ 'src/orders.mjs': `${BASE['src/orders.mjs']}${evil}`, 'src/b.js': `let b;\n${evil}` })
    const { code, out } = scanChange(r)
    assert.equal(code, 1, out)
    assert.match(out, /src\/orders\.mjs:5/)
    assert.match(out, /src\/b\.js:2/)
  })

  it('is not misled by the diff settings of a person', (t) => {
    const r = repo(t)
    const settings = {
      'diff.noprefix': 'true',
      'diff.mnemonicPrefix': 'true',
      'diff.srcPrefix': 'x/',
      'diff.dstPrefix': 'y/',
      'diff.relative': 'true',
      'color.ui': 'always'
    }
    for (const [key, value] of Object.entries(settings)) git(['config', key, value], r)
    r.put({ 'b/a/new.mjs': evil })
    git(['add', '.'], r)
    const change = changesOf(r.project, { base: 'main' })
    assert.deepEqual(
      change.files.map((f) => [f.file, f.added.length]),
      [['b/a/new.mjs', 1]]
    )
    assert.deepEqual(change.unread, [])
  })

  it('decodes a quoted path and finds its lines', { skip: process.platform === 'win32' }, (t) => {
    assert.equal(unquote('"a/\\305\\274 \\"x\\"\\t.js"'), 'a/ż "x"\t.js')
    assert.equal(unquote('plain.js'), 'plain.js')
    const r = repo(t)
    const names = ['src/od "x".js', 'src/tab\there.js', 'src/żółć 1.js', 'src/back\\slash.js']
    r.put(Object.fromEntries(names.map((n) => [n, evil])))
    git(['add', '.'], r)
    const change = changesOf(r.project, { base: 'main' })
    assert.deepEqual(change.files.map((f) => [f.file, f.added.length]).sort(), names.map((n) => [n, 1]).sort())
    assert.equal(
      JSON.parse(run(script('security-audit', 'code-patterns.mjs'), ['--base', 'main', '--json'], r).out).hits.length,
      4
    )
    git(['commit', '-qm', 'feat: names'], r)
    git(['mv', names[0], 'src/new "y".js'], r)
    git(['commit', '-qm', 'refactor: rename'], r)
    assert.equal(parseDiff(git(['diff', '-M', 'HEAD~1'], r))[0].file, 'src/new "y".js')
  })

  it('names a changed file whose lines it could not read', (t) => {
    const r = repo(t)
    r.put({ 'src/logo.mjs': 'a\0b\n', 'src/large.mjs': `${'let a;\n'.repeat(160000)}`, 'src/empty.mjs': '' })
    const untracked = scanChange(r)
    git(['add', '.'], r)
    for (const { code, out } of [untracked, scanChange(r)]) {
      assert.match(out, /not read .*src\/large\.mjs, src\/logo\.mjs$/m)
      assert.equal(code, 1, out)
    }
    const map = run(script('review', 'diff-map.mjs'), ['--base', 'main'], r)
    assert.match(map.out, /not read .*src\/logo\.mjs/)
    assert.equal(map.code, 1, map.out)
    assert.match(run(script('security-audit', 'code-patterns.mjs'), ['src/none.mjs'], r).out, /no such file/)
  })

  it('keeps the lines of a text file with a NUL far inside, or with one in the lines that went', (t) => {
    const r = repo(t)
    const filler = 'let a;\n'.repeat(1500)
    r.put({ 'src/was.mjs': 'a\0b\n', 'src/far.mjs': filler })
    git(['add', '.'], r)
    git(['commit', '-qm', 'chore: files'], r)
    git(['branch', '-f', 'main'], r)
    r.put({ 'src/was.mjs': evil, 'src/far.mjs': `${filler}// \0\n${evil}` })
    const change = changesOf(r.project, { base: 'main' })
    assert.deepEqual(change.unread, [])
    assert.deepEqual(
      change.files.map((f) => [f.file, f.added.length, f.removed.length]),
      [
        ['src/far.mjs', 2, 0],
        ['src/was.mjs', 1, 0]
      ]
    )
    const { out } = scanChange(r)
    assert.match(out, /src\/far\.mjs:1502/)
    assert.match(out, /src\/was\.mjs:1/)
  })

  it(
    'does not call a new mode, an empty file or a picture a blind spot',
    { skip: process.platform === 'win32' },
    (t) => {
      const r = repo(t)
      r.put({ 'src/empty.mjs': '', 'img/a.png': 'a\0b' })
      chmodSync(path.join(r.project, 'src/orders.mjs'), 0o755)
      git(['add', '.'], r)
      const change = changesOf(r.project, { base: 'main' })
      assert.deepEqual(change.files.map((f) => f.file).sort(), ['img/a.png', 'src/empty.mjs', 'src/orders.mjs'])
      assert.deepEqual(change.unread, ['img/a.png'])
      assert.equal(scanChange(r).code, 0)
      assert.equal(run(script('review', 'diff-map.mjs'), ['--base', 'main'], r).code, 0)
    }
  )

  it('reads code behind the other line ends of JavaScript and far along a line', (t) => {
    const r = repo(t)
    const sink = 'el.innerHTML = req.query.a;'
    const files = {
      'src/cr.mjs': `let a;\n// note\r${sink}\nlet b;\n`,
      'src/ls.mjs': `let a;\n// note\u2028${sink}\n`,
      'src/ps.mjs': `let a;\n// note\u2029${sink}\n`,
      'src/long.mjs': `let a;\nlet b = '${'a'.repeat(1990)}'; ${sink}${' '.repeat(9000)}${sink}\n`,
      'src/slashes.mjs': `let a;\nlet b = '${'a'.repeat(1491)}//'; ${sink}\n`,
      'src/block.mjs': `let a;\n/* note */ ${sink}\n`,
      'src/private.mjs': `let a;\n#a = (${sink.slice(0, -1)});\n`
    }
    r.put(files)
    const names = Object.keys(files).sort()
    for (const args of [['--base', 'main'], ['--all'], names]) {
      const { hits } = JSON.parse(run(script('security-audit', 'code-patterns.mjs'), [...args, '--json'], r).out)
      assert.deepEqual(
        hits.map((h) => [h.file, h.line, h.tainted]),
        names.map((n) => [n, 2, true])
      )
      assert.ok(hits.every((h) => h.source.includes('innerHTML')))
    }
    r.put({ 'src/debug.mjs': `// note\rdebugger;\n${' '.repeat(3000)}it.only('x')\n` })
    const map = run(script('review', 'diff-map.mjs'), ['--base', 'main'], r).out
    assert.match(map, /debug\.mjs:1 {2}debugger/)
    assert.match(map, /debug\.mjs:2 {2}focused-test/)
  })

  it('covers every character of a long line, with an overlap', () => {
    const text = Array.from({ length: 1300 }, (_, i) => String(i).padStart(5, '0')).join('')
    const rows = numbered(text)
    assert.ok(rows.length > 3)
    rows.forEach((r) => assert.equal(r.text, text.slice(r.at, r.at + r.text.length)))
    rows.slice(1).forEach((r, i) => assert.equal(rows[i].at + rows[i].text.length - r.at, 500))
    assert.equal(rows.at(-1).at + rows.at(-1).text.length, text.length)
    assert.deepEqual(numbered('a\r\nb'), [
      { line: 1, text: 'a' },
      { line: 2, text: 'b' }
    ])
  })

  it('leaves out a comment and nothing after it', () => {
    const left = (text, file = 'a.js', all = [text]) => codeOf({ text, line: all.length }, file, all).trim()
    assert.equal(left('// a'), '')
    assert.equal(left('/* a */ /* b */ c()'), 'c()')
    assert.equal(left('/*/ a'), '')
    assert.equal(left('# a', 'a.py'), '')
    assert.equal(left('#a = 1'), '#a = 1')
    assert.equal(left('#[Attr] a()', 'a.php'), '#[Attr] a()')
    assert.equal(left('// a ?> <?php b();', 'a.php'), '<?php b();')
    assert.equal(left(' * a', 'a.js', ['/**', ' * a']), '')
    assert.equal(left(' */ b()', 'a.js', ['/**', ' */ b()']), 'b()')
    assert.equal(left('* b()', 'a.js', ['a', '* b()']), '* b()')
  })

  it('says how many files --all leaves out', (t) => {
    const r = repo(t)
    r.put({ 'dist/a.js': evil })
    const { out } = run(script('security-audit', 'code-patterns.mjs'), ['--all'], r)
    assert.match(out, /left out: 1 file\(s\) in vendor, build/)
  })

  it('escapes the control characters of a name in all it prints', { skip: process.platform === 'win32' }, (t) => {
    const esc = String.fromCharCode(27)
    assert.equal(shown(`a${esc}[2J\n\u202eb ż`), 'a\\x1b[2J\\x0a\\u{202e}b ż')
    assert.equal(json({ a: `\u202e\u009b${esc}` }), '{\n  "a": "\\u202e\\u009b\\u001b"\n}')
    const r = repo(t)
    const odd = (name) => `src/${esc}[2J${name}`
    const route = (args) => `export function load(${args}) {}\napp.get('/old${esc}[2J', load);\n`
    r.put({ [odd('old.mjs')]: 'export const gone = () => 1;\n', 'src/api.mjs': route(`a = '${esc}[2J'`) })
    git(['add', '.'], r)
    git(['commit', '-qm', 'chore: names'], r)
    git(['branch', '-f', 'main'], r)
    r.put({
      [odd('old.mjs')]: `console.log(password);\nconsole.log(user.password);\n${evil}`,
      'src/api.mjs': route(`b = '${esc}[3J'`).replace('/old', '/new'),
      'src/view.mjs': `el.innerHTML = req.query.a + '${esc}[2J';\n`,
      [odd('nul.mjs')]: 'a\0b',
      [odd('a.test.mjs')]: "it.only('x', () => {})\n"
    })
    const scripts = [
      ['security-audit', 'code-patterns.mjs'],
      ['review', 'diff-map.mjs'],
      ['refactor', 'surface.mjs'],
      ['observability', 'log-audit.mjs'],
      ['backend-tests', 'test-smells.mjs'],
      ['refactor', 'hotspots.mjs']
    ]
    for (const [skill, name] of scripts) {
      const { out } = run(script(skill, name), name === 'hotspots.mjs' ? [] : ['--base', 'main'], r)
      assert.ok(!out.includes(esc), `${name}: ${JSON.stringify(out)}`)
      assert.match(out, /src\/\\x1b\[2J/, name)
    }
    assert.match(run(script(...scripts[0]), ['--base', 'main'], r).out, /innerHTML = .*\\x1b\[2J/)
    assert.match(run(script(...scripts[2]), ['--base', 'main'], r).out, /load .*\\x1b\[2J.* -> .*\\x1b\[3J/)
    const missing = run(script('security-audit', 'code-patterns.mjs'), [odd('none.mjs')], r)
    assert.equal(missing.code, 2)
    assert.ok(!missing.out.includes(esc))
  })

  it('names a submodule that moved, whatever .gitmodules says', (t) => {
    const r = repo(t)
    const inner = { cwd: path.join(r.project, 'vendor/lib'), env: r.env }
    r.put({
      'vendor/lib/a.mjs': 'let a;\n',
      '.gitmodules': '[submodule "lib"]\n\tpath = vendor/lib\n\turl = ./lib\n\tignore = all\n'
    })
    initRepo(inner.cwd, r.env)
    git(['add', '.'], inner)
    git(['commit', '-qm', 'feat: one'], inner)
    const link = () => git(['rev-parse', 'HEAD'], inner).trim()
    git(['update-index', '--add', '--cacheinfo', `160000,${link()},vendor/lib`], r)
    git(['add', '.gitmodules'], r)
    git(['commit', '-qm', 'chore: submodule'], r)
    git(['branch', '-f', 'main'], r)
    assert.deepEqual(changesOf(r.project, { base: 'main' }).files, [])
    r.put({ 'vendor/lib/a.mjs': evil })
    git(['commit', '-qam', 'feat: two'], inner)
    for (const staged of [false, true]) {
      if (staged) git(['update-index', '--cacheinfo', `160000,${link()},vendor/lib`], r)
      const change = changesOf(r.project, { base: 'main' })
      assert.deepEqual(change.links, ['vendor/lib'])
      assert.deepEqual(change.unread, ['vendor/lib'])
      const map = run(script('review', 'diff-map.mjs'), ['--base', 'main'], r)
      for (const { code, out } of [scanChange(r), map]) {
        assert.equal(code, 1, out)
        assert.match(out, /not read .*a submodule\): vendor\/lib$/m)
      }
    }
  })

  it('ends with 2 when git fails, never with "nothing found"', { skip: process.platform === 'win32' }, (t) => {
    const r = repo(t)
    r.put({ 'src/orders.mjs': evil })
    const head = git(['rev-parse', 'main:src/orders.mjs'], r)
    const object = path.join(r.project, '.git', 'objects', head.slice(0, 2), head.slice(2))
    chmodSync(object, 0o644)
    writeFileSync(object, 'broken')
    const scripts = [
      ['security-audit', 'code-patterns.mjs'],
      ['observability', 'log-audit.mjs'],
      ['review', 'diff-map.mjs'],
      ['refactor', 'surface.mjs']
    ]
    for (const [skill, name] of scripts) {
      const { code, out } = run(script(skill, name), ['--base', 'main'], r)
      assert.equal(code, 2, `${name}: ${out}`)
      assert.match(out, /failed \(git /, name)
    }
    writeFileSync(path.join(r.project, '.git', 'index'), 'broken')
    for (const [skill, name] of [
      ['backend-tests', 'test-smells.mjs'],
      ['security-audit', 'code-patterns.mjs']
    ])
      assert.equal(run(script(skill, name), ['--all'], r).code, 2, name)
    assert.equal(run(script('refactor', 'hotspots.mjs'), [], r).code, 2)
  })

  it('refuses a base without a common commit and reads a repository without any', (t) => {
    const r = repo(t)
    git(['checkout', '-q', '--orphan', 'other'], r)
    git(['commit', '-qm', 'feat: other'], r)
    const apart = scanChange(r)
    assert.equal(apart.code, 2, apart.out)
    assert.match(apart.out, /no common commit/)
    const b = sandbox()
    t.after(b.cleanup)
    initRepo(b.project, b.env)
    writeFileSync(path.join(b.project, 'a.js'), evil)
    const at = { cwd: b.project, env: b.env }
    git(['add', '.'], at)
    assert.equal(run(script('security-audit', 'code-patterns.mjs'), [], at).code, 1)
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

  it('sees a change late in a long signature, on many lines or one', () => {
    const wide = (last) =>
      `export function a(${Array.from({ length: 90 }, (_, i) => `p${i}`).join(', ')}, ${last}) {}\n`
    const tall = (last) => wide(last).replaceAll(', ', ',\n  ')
    for (const make of [wide, tall]) {
      const [before, after] = ['b', 'c'].map((l) => surfaceOf('a.js', make(l)).map((s) => ({ ...s, file: 'a.js' })))
      assert.deepEqual(
        compare(before, after).map((c) => c.change),
        ['changed']
      )
    }
    const far = `let a = '${'a'.repeat(5000)}'; use(process.env.LATE_ONE)\n`
    assert.deepEqual(
      surfaceOf('a.js', far).map((s) => s.name),
      ['LATE_ONE']
    )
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
