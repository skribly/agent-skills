/*
 * The check for broken skill links reads link targets in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../cli/lib/skills.mjs', import.meta.url), 'utf8')
const linkTargets = new Function(
  `${source.slice(source.indexOf('const isLinkSpace ='), source.indexOf('export function brokenLinks'))}
return linkTargets`
)()

describe('link targets in skills', () => {
  it('returns the same targets as the earlier pattern', () => {
    assert.ok(source.includes('linkTargets(text)'))
    const old = /\]\(([^)\s]+)\)/g
    const parts = ['](', ']', '(', ')', 'a', ' ', '\n', '#']
    let seed = 165
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(
        [...linkTargets(text)],
        [...text.matchAll(old)].map((m) => m[1]),
        JSON.stringify(text)
      )
    }
  })

  it('reads text with many unfinished links quickly', () => {
    const started = Date.now()
    assert.deepEqual([...linkTargets(']('.repeat(50000))], [])
    assert.ok(Date.now() - started < 1000)
  })
})
