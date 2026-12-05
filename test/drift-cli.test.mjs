/*
 * Tests of `agent-skills drift` (cli/lib/drift.mjs): a missing npm script and a missing path are reported with their
 * line (under dot folders such as .docs/ too), fenced blocks, placeholders, other-repository paragraphs, .gitignore entries and .skribly/drift.json skip what
 * they should, the exit code is 1 on a finding, --json stays English and --lang pl speaks Polish, and the key sets of
 * the two language files match.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { checkDrift, formatDrift } from '../cli/lib/drift.mjs'
import { text } from '../cli/lib/lang.mjs'
import { cli, git, initRepo, REPO, sandbox } from './helpers.mjs'

const put = (root, rel, content) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), content)
}

function project(box, agents, extra = {}) {
  const root = box.project
  initRepo(root, box.env)
  put(root, 'package.json', JSON.stringify({ name: 'demo', scripts: { test: 'x', check: 'x', 'test:e2e': 'x' } }))
  put(root, 'AGENTS.md', agents)
  put(root, 'src/app/main.mjs', 'export {}\n')
  put(root, 'docs/how-to/guide.md', '# guide\n')
  for (const [rel, content] of Object.entries(extra)) put(root, rel, content)
  git(['add', '.'], { cwd: root, env: box.env })
  return root
}

describe('drift', () => {
  it('reports a missing script and a missing path with their line, and passes what exists', () => {
    const box = sandbox()
    try {
      const root = project(
        box,
        [
          '# Demo',
          '',
          '- Run `npm run check`, `npm test`, `npm run test:e2e` and `npm run lint && npm run build`.',
          '- Code is in `src/app/` and `src/old-name/`; read `docs/how-to/guide.md`, `guide.md` and `GONE.md`.'
        ].join('\n')
      )
      const result = checkDrift(root)
      assert.deepEqual(
        result.findings.map((f) => `${f.line} ${f.kind} ${f.value}`),
        ['3 script lint', '3 script build', '4 path src/old-name/', '4 path GONE.md']
      )
      assert.equal(result.checked.scripts, 5)
      assert.match(formatDrift(result), /^AGENTS\.md:3 package\.json defines no script "lint"/)
    } finally {
      box.cleanup()
    }
  })

  it('skips fences, placeholders that resolve, a folder name found elsewhere, urls, flags and generated folders', () => {
    const box = sandbox()
    try {
      const root = project(
        box,
        [
          '```sh',
          'npm run nothing; cat missing/file.md',
          '```',
          '',
          'Use `src/<name>/main.mjs`, `src/*/main.mjs`, `how-to/`, `https://example.test/a/b`, `--flag/x`,',
          '`node_modules/pkg/index.js`, `dist/app.js`, `~/.config/x/y`, `Node.js`,',
          '`src/<name>/` and `nothing-here/<x>/` count as folders only up to the placeholder.',
          '',
          'A class `src/app/Thing`, a build `lib/dist/app.js`.'
        ].join('\n'),
        { 'src/app/Thing.php': '<?php\n' }
      )
      assert.deepEqual(checkDrift(root).findings, [
        { file: 'AGENTS.md', line: 7, kind: 'path', value: 'nothing-here/' }
      ])
    } finally {
      box.cleanup()
    }
  })

  it('checks paths under dot folders and skips a bare dot file', () => {
    const box = sandbox()
    try {
      const root = project(
        box,
        [
          'Read `.docs/how-to/guide.md`, `./.docs/how-to/guide.md` and `.docs/old/plan.md`.',
          'Tools in `.tools/check.mjs` and `.tools/gone.mjs`; copy `.env` and keep `.gitignore`.'
        ].join('\n'),
        { '.docs/how-to/guide.md': '# guide\n', '.tools/check.mjs': 'export {}\n' }
      )
      assert.deepEqual(
        checkDrift(root).findings.map((f) => `${f.line} ${f.value}`),
        ['1 .docs/old/plan.md', '2 .tools/gone.mjs']
      )
    } finally {
      box.cleanup()
    }
  })

  it('skips a paragraph that names another repository, .gitignore entries and the ignore file', () => {
    const box = sandbox()
    try {
      const root = project(
        box,
        [
          'Plan lives in `acme/core`: `.docs/plan/`, `.docs/plan/rules.md`.',
          '',
          '- Local files go in `.work/` and `private/notes.md`.',
          '- Other repo copy: `elsewhere/file.md` and `kept/file.md`.'
        ].join('\n'),
        {
          '.gitignore': '.work/\nprivate/notes.md\n',
          '.skribly/drift.json': JSON.stringify({ ignore: ['elsewhere/'] })
        }
      )
      assert.deepEqual(
        checkDrift(root).findings.map((f) => f.value),
        ['kept/file.md']
      )
    } finally {
      box.cleanup()
    }
  })

  it('skips a command in another package, a generated line, a route group and a sibling repository folder', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.dir, 'sibling', '.git'), { recursive: true })
      const root = project(
        box,
        [
          'Run `npm run docs -w site` and `cd tests && npm test`, but `npm run docs` is ours.',
          '',
          'Generated, never edited: `out-files/a.md`.',
          'The next line is checked: `hand/b.md`.',
          '',
          'Pages in `(app)/` read `sibling/CHANGELOG.md` and `missing-sibling/CHANGELOG.md`.'
        ].join('\n')
      )
      assert.deepEqual(
        checkDrift(root).findings.map((f) => `${f.line} ${f.value}`),
        ['1 docs', '4 hand/b.md', '6 missing-sibling/CHANGELOG.md']
      )
    } finally {
      box.cleanup()
    }
  })

  it('does not take a renamed folder for another repository', () => {
    const box = sandbox()
    try {
      const root = project(box, 'The code is in `src/old-name` and `src/app/main.mjs`.')
      assert.deepEqual(
        checkDrift(root).findings.map((f) => f.value),
        ['src/old-name']
      )
    } finally {
      box.cleanup()
    }
  })

  it('checks every file of --files and names one that is missing', () => {
    const box = sandbox()
    try {
      const root = project(box, 'Fine: `src/app/`.', { 'NOTES.md': 'See `src/gone/`.\n' })
      const result = checkDrift(root, { files: ['AGENTS.md', 'NOTES.md', 'ABSENT.md'] })
      assert.deepEqual(
        result.findings.map((f) => `${f.file} ${f.value}`),
        ['NOTES.md src/gone/']
      )
      assert.deepEqual(result.missing, ['ABSENT.md'])
      assert.match(formatDrift(result), /ABSENT\.md not found/)
    } finally {
      box.cleanup()
    }
  })

  it('exits 1 on a finding and 0 without one, prints English json and Polish text', () => {
    const box = sandbox()
    try {
      const root = project(box, 'Run `npm run gone` in `src/app/`.')
      const bad = cli(['drift', '--project', root], { env: box.env })
      assert.equal(bad.code, 1, bad.out)
      assert.match(bad.stdout, /AGENTS\.md:1 package\.json defines no script "gone"/)

      const pl = cli(['drift', '--project', root, '--lang', 'pl'], { env: box.env })
      assert.match(pl.stdout, /package\.json nie definiuje skryptu "gone"/)

      const json = cli(['drift', '--project', root, '--json', '--lang', 'pl'], { env: box.env })
      assert.equal(JSON.parse(json.stdout).findings[0].value, 'gone')

      put(root, 'AGENTS.md', 'Run `npm run check` in `src/app/`.')
      const good = cli(['drift', '--project', root], { env: box.env })
      assert.equal(good.code, 0, good.out)
      assert.match(good.stdout, /^0 finding\(s\) in 1 file\(s\)/)
    } finally {
      box.cleanup()
    }
  })

  it('has the same keys in English and Polish and a clean AGENTS.md in this repository', () => {
    const file = (lang) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, 'drift.json'), 'utf8'))
    assert.deepEqual(Object.keys(file('pl')).sort(), Object.keys(file('en')).sort())
    assert.match(text('pl')('drift.summary', { count: 0, files: 1, paths: 2, scripts: 3 }), /rozbieżności: 0/)
    assert.deepEqual(checkDrift(REPO).findings, [])
  })
})
