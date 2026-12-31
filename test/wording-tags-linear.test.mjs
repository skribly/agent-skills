/*
 * Tests that check-wording reads HTML comments and tags in one pass. In `/<!--[\s\S]*?-->|<\/?([A-Za-z][A-Za-z0-9:-]*)(?:"[^"]*"|'[^']*'|[^'"<>])*>/g`
 * an unclosed `<` followed by 80 KB of letters took about 60 s, and repeated unclosed `<!--` rescanned the rest.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tagMatches } from '../.tools/check-wording.mjs'

describe('check-wording tags in one pass', () => {
  it('reads unclosed tags and comments of 200 KB in well under a second', () => {
    const started = Date.now()
    tagMatches(`<${'a'.repeat(200_000)}`)
    tagMatches('<!--'.repeat(50_000))
    tagMatches('<a "'.repeat(50_000))
    assert.ok(Date.now() - started < 1000)
  })

  it('keeps the matches the old pattern found', () => {
    const found = tagMatches('x<!-- c -->y<a href="a>b">z</a><br/><!-- open <b>').map((m) => [m.index, m.text, m.name])
    assert.deepEqual(found, [
      [1, '<!-- c -->', undefined],
      [12, '<a href="a>b">', 'a'],
      [27, '</a>', 'a'],
      [31, '<br/>', 'br'],
      [46, '<b>', 'b']
    ])
    assert.deepEqual(
      tagMatches('<a <b>').map((m) => m.text),
      ['<b>']
    )
    assert.deepEqual(
      tagMatches('<!-- a <!-- b -->').map((m) => m.text),
      ['<!-- a <!-- b -->']
    )
  })
})

describe('check-wording phrases across inline tags', () => {
  it('still finds a phrase split by an inline tag', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wording tags '))
    writeFileSync(join(dir, 'inline.html'), '<p>the <b>content</b> <span class="x">service</span></p>')
    const list = join(dir, 'list.json')
    writeFileSync(
      list,
      JSON.stringify({ groups: { test: { why: 'test', terms: [{ term: 'content service', match: 'phrase' }] } } })
    )
    const script = fileURLToPath(new URL('../.tools/check-wording.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [script, dir, '--list', list], { encoding: 'utf8' })
    assert.match(result.stdout, /inline\.html:1: test: content service/)
  })
})
