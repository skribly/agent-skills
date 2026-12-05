/*
 * Tests of the drift check of the project-docs skill: a renamed file or folder and a removed npm script named in
 * AGENTS.md or .docs/*.md are reported with file and line, while run-time folders, other repositories, placeholders,
 * workspace commands and ignored lines are not; the script exits 1 on drift and 0 without it.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { check, foreignRepository, pathCandidate, scriptCalls } from '../skills/project-docs/scripts/drift.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'project-docs', 'scripts', 'drift.mjs')

function put(box, file, body) {
  mkdirSync(path.dirname(path.join(box.project, file)), { recursive: true })
  writeFileSync(path.join(box.project, file), body)
}

function project(box) {
  put(box, 'package.json', JSON.stringify({ scripts: { test: 'node --test', 'lint:fix': 'x' } }))
  put(box, 'src/http/router.ts', '')
  put(box, '.docs/development.md', 'Run `npm test` and `npm run lint:fix`; the router is `src/http/router.ts:12`.\n')
}

describe('project-docs: drift check', () => {
  it('reads only paths of two or more segments', () => {
    assert.equal(pathCandidate('src/http/router.ts:12'), 'src/http/router.ts')
    assert.equal(pathCandidate('./.docs/development.md#run'), '.docs/development.md')
    assert.equal(pathCandidate('scripts/'), null)
    assert.equal(pathCandidate('skills/<name>/'), null)
    assert.equal(pathCandidate('https://example.test/a/b'), null)
    assert.equal(pathCandidate('@skribly/core'), null)
    assert.equal(pathCandidate('~/code/shop'), null)
    assert.equal(pathCandidate('src/**/*.ts'), null)
    assert.equal(pathCandidate('npm run build'), null)
  })

  it('finds npm scripts and skips workspace commands', () => {
    assert.deepEqual(
      scriptCalls('npm run build && npm test').map((c) => c.text),
      ['npm run build', 'npm test']
    )
    assert.deepEqual(scriptCalls('pnpm run dev'), [{ tool: 'pnpm', name: 'dev', text: 'pnpm run dev' }])
    assert.deepEqual(scriptCalls('npm run build -w site'), [])
    assert.deepEqual(scriptCalls('npm ci'), [])
  })

  it('reads owner/name as another repository only when its first part is no folder here', () => {
    const box = sandbox()
    try {
      project(box)
      assert.equal(foreignRepository(box.project, 'skribly/core'), true)
      assert.equal(foreignRepository(box.project, 'src/http'), false)
      assert.equal(foreignRepository(box.project, 'docs/README.md'), false)
    } finally {
      box.cleanup()
    }
  })

  it('passes a project whose docs match the code', () => {
    const box = sandbox()
    try {
      project(box)
      put(box, 'AGENTS.md', '# Agents\n\nRead `.docs/development.md`. Tasks live in `.tasks/12/` (made at run time).\n')
      const { files, findings } = check(box.project)
      assert.deepEqual(files, ['.docs/development.md', 'AGENTS.md'])
      assert.deepEqual(findings, [])
      const run = spawnSync(process.execPath, [SCRIPT, box.project], { encoding: 'utf8', env: box.env })
      assert.equal(run.status, 0, run.stderr)
      assert.match(run.stdout, /nothing drifted/)
    } finally {
      box.cleanup()
    }
  })

  it('reports a moved file, a removed script and a fenced command, and keeps ignored and foreign lines quiet', () => {
    const box = sandbox()
    try {
      project(box)
      put(
        box,
        'AGENTS.md',
        [
          '# Agents',
          '',
          'The router is `src/http/routes.ts`.',
          'Plan in `skribly/core`: `.docs/plan/`.',
          '<!-- drift: ignore -->',
          'Old notes in `src/http/notes.md`.',
          '',
          '```bash',
          'npm run build   # build first',
          'npm run build -w site',
          '```',
          ''
        ].join('\n')
      )
      put(box, '.docs/TODO.md', 'Generated: `src/gone/file.ts` and `npm run nothing`.\n')
      const { findings } = check(box.project)
      assert.deepEqual(findings, [
        { file: 'AGENTS.md', line: 3, kind: 'path', value: 'src/http/routes.ts' },
        { file: 'AGENTS.md', line: 9, kind: 'script', value: 'npm run build' }
      ])
      const run = spawnSync(process.execPath, [SCRIPT, box.project, '--json'], { encoding: 'utf8', env: box.env })
      assert.equal(run.status, 1)
      assert.equal(JSON.parse(run.stdout).findings.length, 2)
      const text = spawnSync(process.execPath, [SCRIPT, box.project], { encoding: 'utf8', env: box.env })
      assert.match(text.stdout, /AGENTS\.md:3 {2}missing path {2}src\/http\/routes\.ts/)
    } finally {
      box.cleanup()
    }
  })

  it('refuses unknown options', () => {
    const run = spawnSync(process.execPath, [SCRIPT, '--strict'], { encoding: 'utf8' })
    assert.equal(run.status, 2)
  })
})
