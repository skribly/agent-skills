/*
 * Tests for the agent-skills task folder validator (W4-A-T26, D67): verifies canonical
 * `.skribly/tasks/<KEY>/` validation, legacy `.tasks/<id>/` compatibility with warning,
 * forward-compatible unknown front matter keys, bad key rejection, and STATE.md 64 KiB cap.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { MAX_STATE_BYTES, validateTaskFolder, validateTasksRoot } from '../cli/lib/task-files.mjs'

describe('agent-skills task folder validator (W4-A-T26)', () => {
  it('validates canonical .skribly/tasks/<KEY>/ with unknown fields and warns on legacy .tasks/', () => {
    const root = mkdtempSync(join(tmpdir(), 'skribly-tasks-t26-'))
    try {
      const canonical = join(root, '.skribly/tasks/SKR-42')
      mkdirSync(canonical, { recursive: true })
      writeFileSync(
        join(canonical, 'TASK.md'),
        '---\nformat: 1\nkey: SKR-42\ntitle: Add task validator\nsource: skribly-tracker\nfutureField: keep-me\n---\n\n# Body\n',
        'utf8'
      )
      writeFileSync(join(canonical, 'STATE.md'), '## Done\n- Implemented\n', 'utf8')

      const legacy = join(root, '.tasks/old-task')
      mkdirSync(legacy, { recursive: true })
      writeFileSync(join(legacy, 'TASK.md'), '---\nkey: old-task\ntitle: Legacy task\n---\n', 'utf8')

      const report = validateTasksRoot(root)
      assert.equal(report.ok, true)
      assert.equal(report.tasks.length, 2)
      assert.equal(report.warnings.length, 1)
      assert.match(report.warnings[0], /\.skribly\/tasks\/old-task/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects invalid keys and oversized STATE.md files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skribly-tasks-bad-'))
    try {
      writeFileSync(join(dir, 'TASK.md'), '---\nkey: BAD KEY!\ntitle: Broken\n---\n', 'utf8')
      writeFileSync(join(dir, 'STATE.md'), 'x'.repeat(MAX_STATE_BYTES + 10), 'utf8')
      const res = validateTaskFolder(dir)
      assert.equal(res.ok, false)
      assert.ok(res.errors.some((e) => e.includes('Invalid or missing key')))
      assert.ok(res.errors.some((e) => e.includes('STATE.md exceeds')))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
