/*
 * README summaries keep the text of links and images, and rule sections join their lines,
 * with both readers going through the text once when brackets or spaces are not followed by the expected character.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { readmeSummary as shared } from '../shared/scripts/project.mjs'
import { readmeSummary as skill } from '../skills/project/scripts/project.mjs'

const prefix = 'A project summary that is long enough: '

describe('README summaries and rule sections', () => {
  it('keeps the text of links and images as the earlier pattern did', () => {
    let seed = 7
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    const parts = ['!', '[', ']', '(', ')', 'a', ' ', '](', '$$']
    for (let count = 0; count < 2000; count += 1) {
      let text = ''
      const length = random(18)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const expected = (prefix + text)
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
      assert.equal(shared(prefix + text), expected, text)
      assert.equal(skill(prefix + text), expected, text)
    }
  })

  it('joins lines of rule sections and keeps other spaces', () => {
    for (const file of ['../cli/lib/rule-files.mjs', '../cli/lib/rules.mjs']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      const begin = source.indexOf('const foldLineBreaks =')
      const end = source.indexOf('\n\n', source.indexOf('const section = (body, name) =>'))
      assert.ok(begin >= 0 && end > begin)
      const section = new Function(`${source.slice(begin, end)}\nreturn section`)()
      for (const text of ['one  two\n three', 'one\t\r\n\n two', 'one\rtwo  three', 'one \u00a0 two\u2028three', '']) {
        assert.equal(section(`## Fix\n${text}\n## Other\nignored`, 'Fix'), text.trim().replace(/\s*\n\s*/g, ' '))
      }
      const started = Date.now()
      const text = `one${' '.repeat(100_000)}two`
      assert.equal(section(`## Fix\n${text}`, 'Fix'), text)
      assert.ok(Date.now() - started < 1000)
    }
  })

  it('reads README summaries with many unclosed links in one pass', () => {
    const started = Date.now()
    for (const read of [shared, skill]) {
      assert.equal(read(prefix + '['.repeat(100_000)), (prefix + '['.repeat(100_000)).slice(0, 297) + '...')
      assert.equal(read(prefix + '[a]('.repeat(30_000)), (prefix + '[a]('.repeat(30_000)).slice(0, 297) + '...')
    }
    assert.ok(Date.now() - started < 3000)
  })
})
