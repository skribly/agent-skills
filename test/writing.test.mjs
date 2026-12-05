/*
 * Tests of skills/writing/scripts/check.mjs: the avoid lists are read from the reference files, the before example
 * of each list is flagged and the after example is clean, code and URLs are skipped, and in a diff only added lines
 * of text files count.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { checkLines, diffLines, loadRules, parseList, textLines } from '../skills/writing/scripts/check.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'writing', 'scripts', 'check.mjs')
const example = (lang, which) => {
  const text = readFileSync(path.join(REPO, 'skills', 'writing', 'reference', `avoid-${lang}.md`), 'utf8')
  return text.match(new RegExp(`^${which}: (.+)$`, 'm'))[1]
}

describe('writing: avoid lists', () => {
  it('reads only the Words and Constructions bullets', () => {
    const entries = parseList(
      '## Words\n\n- `foo*` -> bar\n\n## Do instead\n\n- `baz` -> no\n\n## Constructions\n\n- `in order to`\n'
    )
    assert.deepEqual(
      entries.map((e) => `${e.kind}:${e.phrase}:${e.hint}`),
      ['word:foo*:bar', 'construction:in order to:']
    )
  })

  for (const lang of ['en', 'pl']) {
    it(`flags the before example of avoid-${lang}.md and passes the after example`, () => {
      const rules = loadRules(lang)
      assert.ok(rules.length >= 20)
      assert.ok(checkLines(textLines(example(lang, 'Before')), rules).length >= 3)
      assert.deepEqual(checkLines(textLines(example(lang, 'After')), rules), [])
    })
  }

  it('matches word endings and whole words only, and skips code and URLs', () => {
    const rules = loadRules('both')
    const text = [
      'We leveraged it; the leverage was fine.',
      'Unseamless is not a word we check.',
      'Use `in order to` here and see https://example.test/seamless',
      '```',
      'in order to',
      '```',
      'Gdy system posiadał dedykowaną bazę, poprzez nią szło wszystko.'
    ].join('\n')
    const hits = checkLines(textLines(text, 'a.md'), rules)
    assert.deepEqual(
      hits.map((h) => `${h.line}:${h.found}`),
      ['1:leveraged', '1:leverage', '7:posiadał', '7:dedykowaną', '7:poprzez']
    )
  })
})

describe('writing: diffs', () => {
  it('checks only the added lines of text files, with their new line numbers', () => {
    const diff = [
      'diff --git a/README.md b/README.md',
      '--- a/README.md',
      '+++ b/README.md',
      '@@ -3,0 +4,2 @@',
      '+A seamless setup.',
      '+Plain line.',
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1 +1 @@',
      '-const a = 1',
      '+const robust = true'
    ].join('\n')
    const lines = diffLines(diff)
    assert.deepEqual(
      lines.map((l) => `${l.file}:${l.line}`),
      ['README.md:4', 'README.md:5']
    )
    assert.deepEqual(
      checkLines(lines, loadRules('en')).map((h) => `${h.file}:${h.line}:${h.found}`),
      ['README.md:4:seamless']
    )
    assert.equal(diffLines(diff, { all: true }).length, 3)
  })

  it('runs against the git diff and a file, with exit codes', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      writeFileSync(path.join(box.project, 'notes.md'), 'First line.\n')
      git(['add', '.'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      writeFileSync(path.join(box.project, 'notes.md'), 'First line.\nIn order to start, run it.\n')
      const run = (args) =>
        spawnSync(process.execPath, [SCRIPT, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
      const diff = run(['--diff'])
      assert.equal(diff.status, 1)
      assert.match(diff.stdout, /notes\.md:2 {2}"In order to" {2}-> to/)
      writeFileSync(path.join(box.project, 'clean.txt'), 'Run it to start.\n')
      const ok = run(['clean.txt'])
      assert.equal(ok.status, 0)
      assert.match(ok.stdout, /^clean: 2 line\(s\)/)
      assert.equal(run(['--lang', 'de', 'clean.txt']).status, 2)
    } finally {
      box.cleanup()
    }
  })
})
