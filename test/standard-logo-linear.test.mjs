/*
 * The README title check reads a centred logo block in one pass: the pattern with `(?:(?!</p>)[\s\S])*` took about 4 s
 * for a block of 160 KB that never closes, and grows with the square of the length.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../.tools/check-standard.mjs', import.meta.url))
const refused = "must open with a '# ' title"

const check = (readme) => {
  const dir = mkdtempSync(join(tmpdir(), 'standard logo '))
  try {
    writeFileSync(join(dir, 'README.md'), readme)
    const started = Date.now()
    const result = spawnSync(process.execPath, [script, dir, '--docs-only'], { encoding: 'utf8' })
    return { out: result.stdout + result.stderr, ms: Date.now() - started }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('centred logo block in one pass', () => {
  it('accepts a centred logo block with the name as an h1 element', () => {
    const logo =
      '<p align="center">\n  <img src="logo.svg" alt="Fixture" width="84">\n</p>\n\n<h1 align="center">Fixture</h1>\n'
    assert.ok(!check(logo).out.includes(refused))
    assert.ok(!check('<p align="center"><img></p><h1>Fixture</h1>\n').out.includes(refused))
  })

  it('refuses a logo block without an image, with text after the image, or without the h1 element', () => {
    for (const readme of [
      '<p align="center">logo</p>\n<h1>Fixture</h1>\n',
      '<p align="center"><img src="logo.svg"> text</p>\n<h1>Fixture</h1>\n',
      '<p align="center"><imgx src="logo.svg"></p>\n<h1>Fixture</h1>\n',
      '<p align="center"><img src="logo.svg"></p>\n<p>Fixture</p>\n',
      '<p align="center"><img src="logo.svg"></p>\n<h1x>Fixture</h1x>\n',
      '<p align="center"><img src="logo.svg">\n'
    ]) {
      assert.ok(check(readme).out.includes(refused), readme)
    }
  })

  it('reads 200 KB of unclosed image openers in well under a second', () => {
    const result = check(`<p align="center">${'<img '.repeat(40_000)}`)
    assert.ok(result.out.includes(refused))
    assert.ok(result.ms < 1000, `took ${result.ms} ms`)
  })
})
