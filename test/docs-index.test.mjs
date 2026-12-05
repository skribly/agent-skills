/*
 * Tests of the docs index that `agent-skills init` keeps in AGENTS.md (cli/lib/docs-index.mjs): versions come from
 * the installed package, then the lock file, then the declared range; docs shipped inside an npm package come first;
 * only the text between the markers changes, a second run changes nothing, a project without a framework gets no
 * block, a stale block is removed, and --no-docs-index leaves AGENTS.md alone.
 */

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { applyBlock, BEGIN, docsEntries, END, writeDocsIndex } from '../cli/lib/docs-index.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), typeof text === 'string' ? text : JSON.stringify(text))
}

describe('docs index', () => {
  it('takes the installed version and the docs that ship with the package', () => {
    const box = sandbox()
    try {
      const dir = box.dir
      write(dir, 'package.json', {
        dependencies: { next: '^16.0.0', react: '^19.0.0' },
        devDependencies: { vitest: '^3' }
      })
      write(dir, 'node_modules/next/package.json', { version: '16.3.1' })
      write(dir, 'node_modules/next/dist/docs/index.mdx', '# docs')
      write(dir, 'package-lock.json', { packages: { 'node_modules/react': { version: '19.2.0' } } })
      const e = docsEntries(dir)
      assert.deepEqual(
        e.map((x) => [x.label, x.version, x.source]),
        [
          ['Next.js', '16.3.1', 'installed'],
          ['React', '19.2.0', 'locked'],
          ['Vitest', '3', 'declared']
        ]
      )
      assert.equal(e[0].shipped, 'node_modules/next/dist/docs/')
      const { action } = writeDocsIndex(dir)
      assert.equal(action, 'created')
      const text = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')
      assert.match(text, /^- Next\.js 16\.3\.1: `node_modules\/next\/dist\/docs\/` \(ships with the package\)/m)
      assert.match(text, /^- React 19\.2\.0 \(locked\): https:\/\/react\.dev\/reference\/react$/m)
      assert.match(text, /^- Vitest \(declared \^3\): https:\/\/vitest\.dev\/guide\/$/m)
      assert.equal(writeDocsIndex(dir).action, 'kept')
    } finally {
      box.cleanup()
    }
  })

  it('reads composer, Python, Ruby and Go lock data and picks the docs of that version', () => {
    const box = sandbox()
    try {
      const dir = box.dir
      write(dir, 'composer.json', { require: { 'laravel/framework': '^11.0' } })
      write(dir, 'composer.lock', { packages: [{ name: 'laravel/framework', version: 'v12.4.1' }] })
      write(dir, 'pyproject.toml', '[project]\ndependencies = ["django>=5.0", "django-debug-toolbar"]\n')
      write(dir, 'uv.lock', '[[package]]\nname = "django"\nversion = "5.1.4"\n')
      write(dir, 'Gemfile', "gem 'rails'\n")
      write(dir, 'Gemfile.lock', 'GEM\n  specs:\n    rails (7.1.3)\n')
      write(dir, 'go.mod', 'module x\n\ngo 1.23\n\nrequire github.com/gin-gonic/gin v1.10.0\n')
      const text = applyBlock('', docsEntries(dir))
      assert.match(text, /^- Laravel 12\.4\.1 \(locked\): https:\/\/laravel\.com\/docs\/12\.x$/m)
      assert.match(text, /^- Django 5\.1\.4 \(locked\): https:\/\/docs\.djangoproject\.com\/en\/5\.1\/$/m)
      assert.match(text, /^- Rails 7\.1\.3 \(locked\): https:\/\/guides\.rubyonrails\.org\/v7\.1\/$/m)
      assert.match(text, /^- Gin 1\.10\.0 \(locked\): /m)
      assert.match(text, /^Go: `go doc <package>`/m)
      assert.equal((text.match(/^- /gm) || []).length, 4, 'django-debug-toolbar is not Django')
    } finally {
      box.cleanup()
    }
  })

  it('changes only the text between the markers and removes a stale block', () => {
    const entries = [{ label: 'Hono', version: '4.6.0', source: 'installed', url: 'https://hono.dev/docs', eco: 'npm' }]
    const mine = '# Mine\r\n\r\nKeep this.\r\n'
    const once = applyBlock(mine, entries)
    assert.ok(once.startsWith(mine.trimEnd()))
    assert.ok(once.includes(`${BEGIN}\r\n`), 'keeps the CRLF line ends of the file')
    const edited = once.replace('Keep this.', 'Keep this, edited.')
    const updated = applyBlock(edited, [{ ...entries[0], version: '4.7.0' }])
    assert.match(updated, /Keep this, edited\./)
    assert.match(updated, /Hono 4\.7\.0/)
    assert.equal(updated.split(BEGIN).length, 2)
    const removed = applyBlock(`${updated}\r\nAfter.\r\n`, [])
    assert.ok(!removed.includes(BEGIN) && !removed.includes(END))
    assert.match(removed, /Keep this, edited\.\r\n\r\nAfter\.\r\n$/)
    assert.equal(applyBlock('# Mine\n', []), '# Mine\n')
  })

  it('init writes the block once, and --no-docs-index leaves AGENTS.md alone', () => {
    const box = sandbox()
    try {
      const project = path.join(box.dir, 'node-api')
      cpSync(path.join(REPO, 'test', 'fixtures', 'projects', 'node-api'), project, { recursive: true })
      write(project, 'AGENTS.md', '# Orders API\n\nRun the tests before a commit.\n')
      const skipped = cli(['init', '--project', project, '--agents', 'claude', '--no-docs-index'], { env: box.env })
      assert.equal(skipped.code, 0, skipped.out)
      assert.equal(
        readFileSync(path.join(project, 'AGENTS.md'), 'utf8'),
        '# Orders API\n\nRun the tests before a commit.\n'
      )
      const r = cli(['init', '--project', project, '--agents', 'claude'], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /^Docs index: AGENTS\.md added · Express 4\.21\.2$/m)
      const text = readFileSync(path.join(project, 'AGENTS.md'), 'utf8')
      assert.ok(
        text.startsWith('# Orders API\n\nRun the tests before a commit.\n\n<!-- BEGIN:agent-skills-docs-index -->')
      )
      assert.match(text, /^- Express \(declared \^4\.21\.2\): https:\/\/expressjs\.com\/en\/4x\/api\.html$/m)
      const again = cli(['init', '--project', project, '--agents', 'claude', '--json'], { env: box.env })
      assert.equal(JSON.parse(again.stdout).docsIndex.action, 'kept')
      assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), text)
    } finally {
      box.cleanup()
    }
  })

  it('writes no AGENTS.md for a project without a known framework', () => {
    const box = sandbox()
    try {
      write(box.dir, 'package.json', { dependencies: { 'left-pad': '1.3.0' } })
      assert.equal(writeDocsIndex(box.dir).action, 'kept')
      assert.ok(!existsSync(path.join(box.dir, 'AGENTS.md')))
    } finally {
      box.cleanup()
    }
  })
})
