/*
 * Plan templates are read in one pass: the fenced block, the headings and the hints.
 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { readTemplate } from '../skills/plan-step/scripts/plan-step.mjs'
import { sandbox } from './helpers.mjs'

const earlier = (body) => {
  const block = body.match(/```[^\n]*\n([\s\S]*?)\n```/)
  if (!block) return { error: 'section 23.6 has no template block' }
  const lines = block[1].split('\n')
  const headings = lines
    .filter((l) => /^## /.test(l))
    .map((l) =>
      l
        .replace(/^## /, '')
        .replace(/\s{2,}.*$/, '')
        .trim()
    )
  if (!headings.length) return { error: 'section 23.6 template has no ## headings' }
  const hints = [...headings, '', 'A'].map((h) =>
    (lines.find((l) => l.startsWith(`## ${h}`)) || '').replace(/^## .*?\s{2,}/, '').trim()
  )
  return { headings, hints }
}

const actual = (dir) => {
  try {
    const t = readTemplate(dir)
    return {
      headings: t.headings,
      hints: [...t.headings, '', 'A'].map((h) => t.hint(h))
    }
  } catch (error) {
    return { error: error.message }
  }
}

describe('plan template reading', () => {
  it('reads the same blocks, headings and hints as the earlier patterns', () => {
    const box = sandbox()
    try {
      const file = path.join(box.project, 'agents.md')
      let seed = 105
      const random = (n) => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return Math.floor(seed / 65536) % n
      }
      const parts = ['a', ' ', ' ', '\t', '\r', '\u2028', '\u2029', '`', '```']
      const fences = ['```', '\n', '`', 'a', '\r', '## A']
      for (let n = 0; n < 600; n++) {
        const line = Array.from({ length: random(10) }, () => parts[random(parts.length)]).join('')
        let body = `\`\`\`md\n## ${line}\n## A  hint\nStatus, Track\n\`\`\``
        if (n % 2 === 1) {
          body =
            Array.from({ length: random(9) }, () => fences[random(fences.length)]).join('') +
            (n % 4 === 1 ? '\n## B  text\n```' : '')
        }
        writeFileSync(file, `### 23.6 Template\n\n${body}`)
        assert.deepEqual(actual(box.project), earlier(`\n${body}`), JSON.stringify(body))
      }
    } finally {
      box.cleanup()
    }
  })

  it('reads long templates with many fences and whitespace', () => {
    const box = sandbox()
    try {
      const file = path.join(box.project, 'agents.md')
      const started = Date.now()
      writeFileSync(file, `### 23.6 Template\n${'``` ``` '.repeat(20000)}\nabc`)
      assert.deepEqual(actual(box.project), {
        error: 'section 23.6 has no template block'
      })
      const line = `A${'  x'.repeat(30000)}\rtail`
      writeFileSync(file, `### 23.6 Template\n\`\`\`\n## ${line}\n## Goal  (the goal)\n\`\`\`\n`)
      const t = readTemplate(box.project)
      assert.equal(t.headings[0], line)
      assert.equal(t.hint('Goal'), '(the goal)')
      assert.ok(Date.now() - started < 1000)
    } finally {
      box.cleanup()
    }
  })
})
