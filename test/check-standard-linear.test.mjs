/*
 * check-standard reads the README, the catalog and AGENTS.md in one pass:
 * the earlier patterns read the same text again for many unclosed image tags, blank lines or spaces.
 */
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../.tools/check-standard.mjs', import.meta.url), 'utf8')

const run = (files) => {
  const part = source
    .slice(source.indexOf('function standardSpace'), source.indexOf('function git('))
    .replaceAll('export function', 'function')
  const check = new Function(
    'files',
    `const DOC_FILES = []
const isFile = (path) => path in files
const read = (path) => files[path]
const join = (dir, name) => name
const stripCode = (text) => text
const README_SECTIONS = [['quick start', true], ['development', true]]
const DOCS_ONLY_SECTIONS = README_SECTIONS
const AUTHORS = []
${part}
return { checkDocs, checkTitle, checkReadme }`
  )(files)
  const problems = []
  check.checkDocs?.('', problems)
  if ('README.md' in files) check.checkReadme?.('', problems)
  return problems
}

const title = (readme) => run({ 'README.md': readme }).some((problem) => problem.startsWith('README.md must open'))

const catalog = (text) => run({ 'catalog-info.yaml': text }).filter((problem) => problem.includes('spec.'))

const sections = (readme) =>
  run({ 'README.md': readme }).filter(
    (problem) => problem.includes('README.md lacks') || problem.includes('out of order')
  )

describe('repository standard checks in one pass', () => {
  it('keeps recognizing titles with and without a logo', () => {
    assert.deepEqual(title('<p align="center"><img src="logo.svg"></p>\n<h1>Name</h1>'), false)
    assert.deepEqual(title('<p align="center"></p><img></p><h1>Name</h1>'), true)
    assert.deepEqual(title('# Name'), false)
  })

  it('keeps recognizing indented catalog fields', () => {
    assert.deepEqual(catalog('spec:\n  owner: team\n  lifecycle: production\n  system: core\n'), [])
    assert.deepEqual(catalog('owner: team\nlifecycle:\nsystem: core'), [
      'catalog-info.yaml lacks spec.owner',
      'catalog-info.yaml lacks spec.lifecycle',
      'catalog-info.yaml lacks spec.system'
    ])
    assert.deepEqual(catalog('\towner:\n team\ncatalog\n  lifecycle: x'), ['catalog-info.yaml lacks spec.system'])
  })

  it('keeps recognizing README sections and their order', () => {
    assert.deepEqual(sections('# Name\n\n## Quick Start  \r\n## Development\t'), [])
    assert.deepEqual(sections('# Name\n## Development\n## Quick Start'), [
      "README.md has '## development' out of order"
    ])
    assert.deepEqual(sections('# Name\n## Quick Start\n##Development'), [
      "README.md lacks the section '## development'"
    ])
  })

  it('reads long files without repeated scans', () => {
    const started = Date.now()
    const problems = run({
      'README.md': `<p align="center">${'<img x '.repeat(20_000)}</p>\n## ${' '.repeat(20_000)}x${' '.repeat(20_000)}z`,
      'catalog-info.yaml': '\n'.repeat(40_000),
      'AGENTS.md': `${'\n'.repeat(40_000)}line${'\n'.repeat(40_000)}`
    })
    assert.ok(Date.now() - started < 1000, 'took too long')
    assert.equal(problems.includes('catalog-info.yaml lacks spec.owner'), true)
  })
})
