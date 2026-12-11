/*
 * The doctor's CLAUDE.md check: a CLAUDE.md that is exactly the pointer @AGENTS.md gives no warning, a full CLAUDE.md
 * beside an AGENTS.md gives one that names the project-docs skill, and a CLAUDE.md without an AGENTS.md is left alone.
 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { claudeMdStatus, doctor, formatDoctor } from '../cli/lib/doctor.mjs'
import { text } from '../cli/lib/lang.mjs'
import { cli, sandbox } from './helpers.mjs'

const claudeWarnings = (report) => report.warnings.filter((w) => w.startsWith('CLAUDE.md'))

describe('doctor: CLAUDE.md hides AGENTS.md', () => {
  it('gives no warning for the one-line pointer', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      const report = doctor({ project: box.project, env: box.env })
      assert.equal(report.claudeMd.state, 'pointer')
      assert.deepEqual(claudeWarnings(report), [])
    } finally {
      box.cleanup()
    }
  })

  it('warns for a full CLAUDE.md and names the fix', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '# Claude only\n\nRun the tests before a commit.\n')
      const report = doctor({ project: box.project, env: box.env })
      assert.equal(report.claudeMd.state, 'hides')
      const [warning] = claudeWarnings(report)
      assert.match(warning, /project-docs/)
      assert.match(warning, /@AGENTS\.md/)
      assert.match(formatDoctor(report), /project-docs/)
    } finally {
      box.cleanup()
    }
  })

  it('warns when CLAUDE.md imports AGENTS.md and adds more', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '@AGENTS.md\n\nAlso use the staging database.\n')
      assert.equal(claudeMdStatus(box.project).state, 'hides')
    } finally {
      box.cleanup()
    }
  })

  it('leaves a CLAUDE.md alone when there is no AGENTS.md', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '# Claude only\n')
      assert.equal(claudeMdStatus(box.project).state, 'none')
    } finally {
      box.cleanup()
    }
  })

  it('says it in Polish through the CLI', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '# Claude only\n')
      const pl = doctor({ project: box.project, env: box.env, say: text('pl') })
      assert.ok(pl.warnings.some((w) => w.includes('project-docs') && w.includes('wskaźnik')))
      const run = cli(['doctor', '--project', box.project], { env: box.env })
      assert.match(run.out, /CLAUDE\.md is more than the one-line pointer/)
    } finally {
      box.cleanup()
    }
  })
})
