/*
 * This file tests `project export` and `project import` (the import summary in Polish too).
 * Export then import into a fresh folder gives the same .skribly/ set; derived and unknown files stay out; a file
 * that differs is kept unless --force; --dry-run writes nothing; a bundle with a foreign file name, a broken JSON file
 * or a wrong format is refused whole; a symbolic link on the way is refused.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { bundleProblems, exportProject, importProject } from '../cli/lib/project-bundle.mjs'
import { cli } from './helpers.mjs'

const temp = () => mkdtempSync(path.join(tmpdir(), 'bundle-'))
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), text)
}
const read = (root, rel) => readFileSync(path.join(root, rel), 'utf8')

function source() {
  const root = temp()
  put(root, '.skribly/project.json', '{"version":1,"name":"shop"}\n')
  put(root, '.skribly/agent-skills.json', '{"disabled":["seo-audit"],"enabled":[]}\n')
  put(root, '.skribly/lessons.md', '# Project lessons\n\n## [All]\n- 2026-11-20 · review · command · npm run check\n')
  put(root, '.skribly/project.detected.json', '{}\n')
  put(root, '.skribly/ecosystem.md', 'not exported\n')
  return root
}

describe('project bundle', () => {
  it('exports the hand-kept set and imports the same set into a fresh folder', () => {
    const from = source()
    const bundle = exportProject(from)
    assert.deepEqual(Object.keys(bundle.files), ['project.json', 'agent-skills.json', 'lessons.md'])
    const to = temp()
    const results = importProject(to, bundle)
    assert.deepEqual(
      results.map((r) => r.action),
      ['create', 'create', 'create']
    )
    for (const name of Object.keys(bundle.files))
      assert.equal(read(to, `.skribly/${name}`), read(from, `.skribly/${name}`))
    assert.equal(existsSync(path.join(to, '.skribly/ecosystem.md')), false)
    assert.deepEqual(
      importProject(to, bundle).map((r) => r.action),
      ['same', 'same', 'same']
    )
  })

  it('keeps a file that differs unless --force, and writes nothing on a dry run', () => {
    const bundle = exportProject(source())
    const to = temp()
    put(to, '.skribly/project.json', '{"version":1,"name":"mine"}\n')
    const dry = importProject(to, bundle, { dryRun: true })
    assert.equal(existsSync(path.join(to, '.skribly/lessons.md')), false)
    assert.equal(dry[0].action, 'keep')
    importProject(to, bundle)
    assert.match(read(to, '.skribly/project.json'), /mine/)
    importProject(to, bundle, { force: true })
    assert.match(read(to, '.skribly/project.json'), /shop/)
  })

  it('refuses a foreign file, broken JSON, a wrong format and a symbolic link', () => {
    const good = exportProject(source())
    assert.match(bundleProblems({ ...good, files: { '../x': 'a' } })[0], /not part of a project bundle/)
    assert.match(bundleProblems({ ...good, files: { 'project.json': '[1]' } })[0], /not a JSON object/)
    assert.deepEqual(bundleProblems({ format: 'x', version: 2, files: {} }), [
      'format must be "agent-skills-project"',
      'version must be 1'
    ])
    const to = temp()
    assert.throws(() => importProject(to, { ...good, files: { 'notes.txt': 'x' } }), /nothing was written/)
    const outside = temp()
    symlinkSync(outside, path.join(to, '.skribly'), process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(() => importProject(to, good), /symbolic link/)
    assert.throws(() => exportProject(temp()), /no \.skribly\/ setup/)
  })

  it('round-trips through the command line', () => {
    const from = source()
    const to = temp()
    const out = path.join(temp(), 'setup.json')
    assert.equal(cli(['project', 'export', '--project', from, '--out', out]).code, 0)
    const imported = cli(['project', 'import', out, '--project', to])
    assert.equal(imported.code, 0, imported.out)
    assert.match(imported.stdout, /^created: \.skribly\/project\.json$/m)
    assert.equal(read(to, '.skribly/lessons.md'), read(from, '.skribly/lessons.md'))
    assert.match(cli(['project', 'import', '--project', to]).out, /usage: agent-skills project import/)
    const again = cli(['project', 'import', out, '--project', to, '--lang', 'pl'])
    assert.match(again.stdout, /^bez zmian: \.skribly\/project\.json$/m)
    assert.match(again.stdout, /^Dalej: agent-skills init instaluje skille/m)
    assert.match(cli(['project', 'nope', '--lang', 'pl']).out, /nieznane polecenie project "nope"/)
  })
})
