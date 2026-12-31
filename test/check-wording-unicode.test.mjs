/*
 * check-wording lowercases the page once before looking for the end of script and style elements,
 * and keeps the position after characters such as İ, which become longer in lowercase.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const tool = fileURLToPath(new URL('../.tools/check-wording.mjs', import.meta.url))

const run = (html) => {
  const dir = mkdtempSync(join(tmpdir(), 'wording unicode '))
  try {
    mkdirSync(join(dir, 'dist'))
    writeFileSync(join(dir, 'dist', 'index.html'), html)
    writeFileSync(
      join(dir, 'list.json'),
      JSON.stringify({
        groups: { test: { why: 'test', terms: [{ term: 'Pricing', match: 'word', in: 'text' }] } },
        allow: []
      })
    )
    const started = Date.now()
    const result = spawnSync(process.execPath, [tool, 'dist', '--list', 'list.json'], { cwd: dir, encoding: 'utf8' })
    return { out: `${result.stdout}${result.stderr}`, status: result.status, ms: Date.now() - started }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('script and style elements in the wording check', () => {
  it('skips script and style content after characters that change length in lowercase', () => {
    const result = run(
      '<p>İİİİİİİİİİİİİİİİİİİİİİİİİİİİİİ</p><script>Pricing</SCRIPT>\n<p>Pricing</p>\n<style>Pricing</style><p>Pricing</p>\n<p>&#80;ricing</p>'
    )
    const lines = result.out
      .replaceAll('\\', '/')
      .split('\n')
      .filter((line) => line.includes('index.html:'))
    assert.equal(result.status, 1, result.out)
    assert.deepEqual(lines, [
      'dist/index.html:2: test: Pricing',
      'dist/index.html:3: test: Pricing',
      'dist/index.html:4: test: Pricing'
    ])
  })

  it('reads many script elements without lowercasing the page for each one', () => {
    const result = run('<script>Pricing</script>'.repeat(12_000) + '<p>İ</p>')
    assert.equal(result.status, 0, result.out)
    assert.ok(result.ms < 3000, `took ${result.ms} ms`)
  })
})
