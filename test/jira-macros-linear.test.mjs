/*
 * The conversion of tracker text removes formatting macros in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/task/scripts/lib/text.mjs', import.meta.url), 'utf8')
const withoutMacros = new Function(
  `${source.slice(source.indexOf('const MACRO_PLAIN'), source.indexOf('export function jiraToMarkdown'))}
return withoutMacros`
)()

describe('formatting macros in tracker text', () => {
  it('removes the same macros as the earlier pattern', () => {
    assert.ok(source.includes("line = withoutMacros(line.replace(/\\{quote\\}/gi, ''));"))
    const old = /\{color(?::[^}]*)?\}|\{panel(?::[^}]*)?\}|\{noformat\}/gi
    const parts = ['{', '}', '{color', '{COLOR:', '{panel', '{panel:', '{noformat}', '{noformat:', ':', 'x', ' ', 'İ']
    let seed = 157
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let line = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) line += parts[random(parts.length)]
      assert.equal(withoutMacros(line), line.replace(old, ''), JSON.stringify(line))
    }
  })

  it('reads a line with many unclosed macros quickly', () => {
    const started = Date.now()
    const line = '{color:'.repeat(50000)
    assert.equal(withoutMacros(line), line)
    assert.ok(Date.now() - started < 1000)
  })
})
