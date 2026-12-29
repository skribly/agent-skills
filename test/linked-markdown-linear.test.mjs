/*
 * The finder of linked files reads Markdown links in one pass.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { linkedFiles } from '../skills/task/scripts/lib/text.mjs'

const earlier = (markdown, accept) => {
  const out = new Map()
  const text = String(markdown ?? '')
  for (const m of text.matchAll(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (accept(m[2])) out.set(m[2], { name: m[1] || m[2].split('/').pop(), url: m[2] })
  }
  for (const m of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const alt = m[0].match(/\balt=["']([^"']*)["']/i)?.[1]
    if (accept(m[1])) out.set(m[1], { name: alt || m[1].split('/').pop(), url: m[1] })
  }
  return [...out.values()]
}

const all = () => true

describe('Markdown links to files', () => {
  it('returns the same files as the earlier pattern', () => {
    const parts = ['[', ']', ']', '(', ') ', ']', '(', ']', ' ', 'a', '"', '!', '[a](', ')']
    let seed = 159
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(18)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(linkedFiles(text, all), earlier(text, all), JSON.stringify(text))
    }
    for (const text of ['[a](b)', '![a](b "title")', '[a](b "t) "', '[a](b[c](d)', '[a]( [b](c)']) {
      assert.deepEqual(linkedFiles(text, all), earlier(text, all), JSON.stringify(text))
    }
  })

  it('reads text with many unfinished links quickly', () => {
    const started = Date.now()
    assert.deepEqual(linkedFiles('[a]('.repeat(50000), all), [])
    assert.deepEqual(linkedFiles('[a'.repeat(50000), all), [])
    assert.ok(Date.now() - started < 1000)
  })
})
