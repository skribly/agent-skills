/*
 * Newsletter links and seed files remove their final slashes, punctuation or white space in one pass from the end.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { normalizeLink, usedLinks } from '../skills/newsletter/scripts/collect.mjs'
import { endpoint } from '../skills/newsletter/scripts/save-draft.mjs'

describe('endings of newsletter links', () => {
  it('removes the same final slashes as the earlier pattern', () => {
    for (const ending of ['', '/', '///', '//x', '//x///', '/x/?utm_source=a', '/mcp', '/mcp/', '?a=1']) {
      const url = new URL(`https://example.test/news${ending}`)
      const trimmed = url.pathname.replace(/\/+$/, '')
      const expected = new URL(url.href)
      expected.searchParams.delete('utm_source')
      assert.equal(normalizeLink(url.href), `example.test${trimmed}${expected.search}`)
      const draft = new URL(url.href)
      if (!/\/mcp\/?$/.test(draft.pathname)) draft.pathname = `${trimmed}/mcp`
      assert.equal(endpoint(url.href), draft.toString())
    }
  })

  it('reads long newsletter links with many slashes in one pass', () => {
    const value = `example.test/news${'/'.repeat(100_000)}x`
    const started = Date.now()
    assert.ok(normalizeLink(`https://${value}///`) === value)
    assert.ok(endpoint(`https://${value}///`) === `https://${value}/mcp`)
    assert.ok(Date.now() - started < 1000)
  })
})

describe('punctuation of used newsletter links and endings of seed files', () => {
  it('removes the same final punctuation from used links', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'newsletter-endings-'))
    try {
      mkdirSync(path.join(dir, 'one'))
      const links = [
        'https://example.test/a...',
        'https://example.test/b.,;:',
        'https://example.test/c...d',
        `https://example.test/e${'.'.repeat(100_000)}f.;`
      ]
      writeFileSync(path.join(dir, 'one', 'en.md'), links.join('\n'))
      const started = Date.now()
      const found = usedLinks(dir)
      assert.deepEqual(
        [...found].sort(),
        ['example.test/a', 'example.test/b', 'example.test/c...d', `example.test/e${'.'.repeat(100_000)}f`].sort()
      )
      assert.ok(Date.now() - started < 1000)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps seed entries as before and trims long endings in one pass', () => {
    const source = readFileSync(new URL('../skills/seed/scripts/seed.mjs', import.meta.url), 'utf8')
    const code = source
      .slice(source.indexOf('export function extendSeed('), source.indexOf('function context('))
      .replace('export function', 'function')
    const extendSeed = new Function('demoArray', 'entry', `${code}\nreturn extendSeed;`)(
      (text) => ({ close: text.lastIndexOf(']') }),
      (row) => row
    )
    for (const ending of ['', ' ', '\n', '\t\r\n', '\u00a0']) {
      for (const start of ['[', '[{ a: 1 }', '[{ a: "  b" }']) {
        const text = `${start}${ending}]`
        const before = `${start}${ending}`.replace(/\s*$/, '')
        const sep = before.endsWith('[') ? '' : ','
        assert.equal(extendSeed(text, ['{ b: 2 }']), `${before}${sep}\n  { b: 2 }\n]`)
      }
    }
    const middle = `[{ a: "${' '.repeat(100_000)}x" }`
    const started = Date.now()
    assert.ok(extendSeed(`${middle} \n]`, ['{ b: 2 }']) === `${middle},\n  { b: 2 }\n]`)
    assert.ok(Date.now() - started < 1000)
  })
})
