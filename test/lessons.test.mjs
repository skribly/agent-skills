/*
 * Tests of lesson scopes in shared/scripts/lessons.mjs: the scope headings of .skribly/lessons.md, how a scope
 * matches a changed file, and the for-diff command that prints only the lessons for the files a branch changed.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  addLesson,
  globMatch,
  lessonsForFiles,
  parseLessons,
  scopeMatches,
  scopeProblem
} from '../shared/scripts/lessons.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'learn', 'scripts', 'lessons.mjs')
const run = (args, box) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
const write = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), text)
}

describe('lessons: scopes', () => {
  it('files each lesson under its scope heading and reads lines above the first heading as All', () => {
    const box = sandbox()
    try {
      const date = '2026-11-19'
      addLesson(box.project, { source: 'review', kind: 'pitfall', text: 'migrations need a down step', date })
      addLesson(box.project, { source: 'ci-setup', kind: 'command', scope: 'ci', text: 'cache the lockfile', date })
      addLesson(box.project, { source: 'debug', kind: 'pitfall', scope: 'src/cart/', text: 'totals in cents', date })
      addLesson(box.project, { source: 'task', kind: 'convention', text: 'English identifiers only', date })
      addLesson(box.project, { source: 'review', kind: 'pitfall', scope: 'CI', text: 'pin action versions', date })
      const text = readFileSync(path.join(box.project, '.skribly', 'lessons.md'), 'utf8')
      assert.deepEqual(
        parseLessons(text).map((l) => `${l.scope}: ${l.text}`),
        [
          'All: migrations need a down step',
          'All: English identifiers only',
          'CI: cache the lockfile',
          'CI: pin action versions',
          'src/cart: totals in cents'
        ]
      )
      assert.match(text, /\n## \[CI\]\n\n- 2026-11-19 · ci-setup/)
      assert.equal(text.match(/^## \[CI\]$/gm).length, 1)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a scope outside the project or with odd characters', () => {
    assert.match(scopeProblem('../other'), /inside the project/)
    assert.match(scopeProblem('src/$(id)'), /letters, digits/)
    assert.equal(scopeProblem('packages/*/src/**'), null)
    const box = sandbox()
    try {
      assert.throws(
        () => addLesson(box.project, { source: 'task', kind: 'pitfall', scope: '/etc', text: 'x' }),
        /--scope/
      )
    } finally {
      box.cleanup()
    }
  })

  it('matches All, CI files, folder names, path prefixes and globs', () => {
    assert.ok(scopeMatches('All', 'anything.txt'))
    assert.ok(scopeMatches('CI', '.github/workflows/test.yml'))
    assert.ok(scopeMatches('CI', '.gitlab-ci.yml'))
    assert.ok(!scopeMatches('CI', 'src/ci.ts'))
    assert.ok(scopeMatches('cart', 'src/cart/total.ts'))
    assert.ok(!scopeMatches('cart', 'src/cart.ts'))
    assert.ok(scopeMatches('src/cart', 'src/cart/total.ts'))
    assert.ok(!scopeMatches('src/cart', 'src/cartography/map.ts'))
    assert.ok(scopeMatches('*.sql', 'db/migrations/001.sql'))
    assert.ok(scopeMatches('packages/*/src/**', 'packages/web/src/a/b.ts'))
    assert.ok(!scopeMatches('packages/*/src/**', 'packages/web/test/b.ts'))
    const lessons = [
      { scope: 'All', text: 'a' },
      { scope: 'CI', text: 'b' },
      { scope: 'src/cart', text: 'c' }
    ]
    assert.deepEqual(
      lessonsForFiles(lessons, ['src/cart/x.ts']).map((l) => l.text),
      ['a', 'c']
    )
    assert.deepEqual(lessonsForFiles(lessons, []), [])
  })
})

describe('lessons: hostile scopes', () => {
  it('matches a pathological glob against a long path quickly and caps the wildcards', () => {
    const glob = '*a*a*a*a*a*a*a*a*b'
    const long = 'a'.repeat(50000)
    const started = performance.now()
    assert.equal(globMatch(glob, long), false)
    assert.equal(scopeMatches(glob, `src/${long}`), false)
    assert.equal(globMatch('**/**/**/**/x', `${'a/'.repeat(2000)}y`), false)
    assert.ok(performance.now() - started < 1000)
    assert.ok(globMatch('a***b', 'axyzb'))
    assert.match(scopeProblem('*a*a*a*a*a*a*a*a*a*b'), /at most 8 wildcards/)
  })

  it('reads an invalid heading scope as a literal path', () => {
    const text = '# Project lessons\n\n## [*a*a*a*a*a*a*a*a*a*a*b]\n\n- 2026-11-19 · review · pitfall · odd scope\n'
    const [lesson] = parseLessons(text)
    assert.equal(lesson.literal, true)
    assert.deepEqual(lessonsForFiles([lesson], [`x${'a'.repeat(40000)}b`]), [])
    assert.equal(lessonsForFiles([lesson], ['*a*a*a*a*a*a*a*a*a*a*b/file']).length, 1)
  })
})

describe('lessons: for-diff', () => {
  it('prints only the lessons whose scope matches the branch and working tree changes', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'README.md', '# app\n')
      git(['add', '.'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      git(['switch', '-q', '-c', 'feat/cart'], { cwd: box.project, env: box.env })
      write(box.project, 'src/cart/total.ts', 'export const total = 0\n')
      git(['add', '.'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'cart'], { cwd: box.project, env: box.env })
      write(box.project, 'docs/notes.md', 'x\n')
      const date = '2026-11-19'
      addLesson(box.project, { source: 'task', kind: 'convention', text: 'small commits', date })
      addLesson(box.project, { source: 'review', kind: 'pitfall', scope: 'CI', text: 'pin versions', date })
      addLesson(box.project, { source: 'debug', kind: 'pitfall', scope: 'src/cart', text: 'cents only', date })
      const out = run(['for-diff', '--base', 'main'], box)
      assert.equal(out.status, 0, out.stderr)
      assert.match(out.stdout, /2 lesson\(s\) for 3 changed file\(s\)/)
      assert.match(out.stdout, /\[src\/cart\] pitfall: cents only/)
      assert.doesNotMatch(out.stdout, /pin versions/)
      const named = run(['for-diff', '.github/workflows/ci.yml'], box)
      assert.match(named.stdout, /\[CI\] pitfall: pin versions/)
      assert.doesNotMatch(named.stdout, /cents only/)
      const listed = run(['list', '--scope', 'ci'], box)
      assert.equal(listed.stdout.trim(), '[CI] pitfall: pin versions (review, 2026-11-19)')
      const bad = run(['for-diff', '--base', 'no-such-branch'], box)
      assert.equal(bad.status, 1)
      assert.match(bad.stderr, /git diff failed/)
    } finally {
      box.cleanup()
    }
  })
})
