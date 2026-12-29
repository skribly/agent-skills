/*
 * The conversion of tracker text reads inline code, mentions and links in one pass for each kind.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/task/scripts/lib/text.mjs', import.meta.url), 'utf8')
const replaceEnclosed = new Function(
  `${source.slice(source.indexOf('const isTextSpace'), source.indexOf('export function jiraToMarkdown'))}
return replaceEnclosed`
)()

const earlier = {
  mono: (line) => line.replace(/\{\{([^}]+)\}\}/g, '`$1`'),
  account: (line) => line.replace(/\[~accountid:[^\]]+\]/g, '@user'),
  mention: (line) => line.replace(/\[~([^\]]+)\]/g, '@$1'),
  link: (line) => line.replace(/\[([^|\]]+)\|([^\]]+)\]/g, '[$1]($2)'),
  url: (line) => line.replace(/\[(https?:\/\/[^\]\s]+)\]/g, '<$1>')
}

describe('inline markup in tracker text', () => {
  it('converts the same markup as the earlier patterns', () => {
    const parts = [
      '{',
      '}',
      '[',
      ']',
      '|',
      '~',
      'a',
      ' ',
      '$',
      '[~accountid:',
      '[https://',
      '[http://',
      '{{',
      '}}',
      '[~'
    ]
    let seed = 158
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (const [mode, old] of Object.entries(earlier)) {
      assert.ok(source.includes(`'${mode}'`))
      for (let count = 0; count < 3000; count += 1) {
        let line = ''
        const length = random(12)
        for (let index = 0; index < length; index += 1) line += parts[random(parts.length)]
        assert.equal(replaceEnclosed(line, mode), old(line), `${mode}: ${JSON.stringify(line)}`)
      }
    }
  })

  it('reads lines with many unclosed markers quickly', () => {
    const started = Date.now()
    for (const [mode, unit] of [
      ['mono', '{{'],
      ['account', '[~accountid:'],
      ['mention', '[~'],
      ['link', '[a|'],
      ['url', '[https://']
    ]) {
      const line = unit.repeat(50000)
      assert.equal(replaceEnclosed(line, mode), line)
    }
    assert.ok(Date.now() - started < 1000)
  })
})
