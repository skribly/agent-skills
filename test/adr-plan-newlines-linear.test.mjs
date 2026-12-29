/*
 * ADR indexes, new ADRs and planning tasks separate appended text from what comes before it by reading final
 * newlines from the end.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { create, reindex } from '../skills/adr/scripts/adr.mjs'
import { addTask } from '../skills/plan-step/scripts/plan-step.mjs'

const TASK = '## Tasks\n\n- [ ] W1-A-T01 [build] **First.**\n  Files: a\n  Do: b\n  Check: c'
const ENTRY =
  '- [ ] W1-A-T02 [build] **Second.**\n  Files: [[fill]].\n  Do: [[fill]].\n  Check: [[fill]] command and expected result.'

function withoutNewlines(text) {
  if (text.length < 1000) return text.replace(/\n*$/, '')
  let end = text.length
  while (end > 0 && text[end - 1] === '\n') end -= 1
  return text.slice(0, end)
}

function check(dir, before) {
  const index = path.join(dir, 'index')
  mkdirSync(index, { recursive: true })
  writeFileSync(path.join(index, 'README.md'), before)
  reindex(index)
  const written = readFileSync(path.join(index, 'README.md'), 'utf8')
  const expected = `${withoutNewlines(before)}\n\n`
  const suffix = written.slice(expected.length)
  assert.ok(written.startsWith(expected))
  assert.ok(suffix.startsWith('<!--'))

  const adr = path.join(dir, 'adr')
  rmSync(adr, { recursive: true, force: true })
  mkdirSync(adr)
  writeFileSync(path.join(adr, 'template.md'), before)
  const file = create(adr, 'Choose storage', { date: '2026-12-29', extra: 'More' })
  assert.ok(readFileSync(file, 'utf8') === `${expected}## More Information\n\nMore\n`)

  const plan = `${TASK}\n${before}`
  const added = addTask(`${plan}\n## Owner actions\n`, 'build', 'Second')
  const expectedPlan = `${withoutNewlines(`${plan}\n`)}\n${ENTRY}\n\n## Owner actions\n`
  assert.ok(added.text === expectedPlan, JSON.stringify(added.text.slice(-300)))
}

describe('final newlines in ADRs and planning tasks', () => {
  it('writes the same separators as the earlier pattern and reads long text in one pass', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'adr-plan-newlines-'))
    try {
      for (const ending of ['', '\n', '\n\n', '\r\n', ' ']) {
        for (const middle of ['', '\n\nnext']) check(dir, `# Decisions${middle}${ending}`)
      }
      const started = Date.now()
      check(dir, `# Decisions${'\n'.repeat(50_000)}next\n`)
      assert.ok(Date.now() - started < 3000)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
