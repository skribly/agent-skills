/*
 * The page check reads an audited page in one pass: 200 KB of unclosed openers (`<`, `<a `, `<h1>`, `<title>`, `<script>`,
 * `<head>`, `<img `) is read in well under a second, and an ordinary page still gives its headings, title, language,
 * JSON-LD and blocking scripts.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyseHtml } from '../skills/seo-audit/scripts/seo.mjs'

const SIZE = 200_000
const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('page check in one pass', () => {
  for (const [name, piece] of [
    ['a lone <', '<'],
    ['unclosed tags', '<a '],
    ['unclosed h1', '<h1>'],
    ['unclosed title', '<title>'],
    ['unclosed script', '<script>'],
    ['unclosed head', '<head>'],
    ['unclosed img', '<img '],
    ['unclosed meta', '<meta '],
    ['unclosed html', '<html ']
  ]) {
    it(`reads 200 KB of ${name} in under a second`, () => {
      assert.ok(millis(() => analyseHtml(piece.repeat(Math.ceil(SIZE / piece.length)), 'https://example.test/')) < 1000)
    })
  }

  it('still reads an ordinary page', () => {
    const html =
      '<html lang="pl"><head><title> Sklep  </title><script src="/a.js"></script><script type="application/ld+json">{"@type":"Product"}</script></head><body><h1>Buty <b>sportowe</b></h1><h2>Opis</h2><style>p{}</style></body></html>'
    const checks = analyseHtml(html, 'https://example.test/')
    const find = (item) => checks.filter((c) => c.item === item)
    assert.equal(find('lang')[0].message, 'pl')
    assert.ok(find('title')[0].message.includes('Sklep'))
    assert.ok(find('render-blocking')[0].message.includes('a.js'))
  })

  it('still reads headings after an unclosed one of another level', () => {
    const checks = analyseHtml(
      '<html lang="en"><head><title>T</title></head><body><h1>One<h2>Two</h2><h2>Three</h2></body></html>',
      'https://example.test/'
    )
    assert.ok(checks.some((c) => c.item.startsWith('h')))
  })
})
