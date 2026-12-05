/*
 * Tests of the adr skill script and its eval: the file it writes carries the four Skribly fields,
 * an accepted ADR is guarded and superseded by a link, and the index follows.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { problems, slugify } from '../skills/adr/scripts/adr.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'adr', 'scripts', 'adr.mjs')
const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })
const filled = (text) =>
  text.replace(/TODO[^\n]*/g, (m) =>
    m.startsWith('TODO: high') ? 'high, measured twice' : 'a check in CI, test/boundary.test.ts as the fitness function'
  )

describe('adr script', () => {
  it('slugifies titles', () => {
    assert.equal(slugify('Use Hono, not Express!'), 'use-hono-not-express')
    assert.equal(slugify('Łódź tenancy'), 'lodz-tenancy')
  })

  it('eval 1: writes a numbered file where grep -c "Exit plan" is at least 1, and updates the index', () => {
    const box = sandbox()
    try {
      const r = run(box.project, 'new', 'Use Hono for HTTP')
      assert.equal(r.status, 0, r.stderr)
      const file = path.join(box.project, r.stdout.trim())
      assert.match(path.basename(file), /^0001-use-hono-for-http\.md$/)
      const text = readFileSync(file, 'utf8')
      assert.ok(text.match(/Exit plan/g).length >= 1)
      for (const f of ['Confidence', 'Reopen when', 'Confirmation']) assert.match(text, new RegExp(`### ${f}`))
      assert.match(
        readFileSync(path.join(box.project, '.docs/adr/README.md'), 'utf8'),
        /\[0001\]\(0001-use-hono-for-http\.md\) \| Use Hono for HTTP \| proposed/
      )
      assert.equal(run(box.project, 'check').status, 0, 'a proposed ADR may still hold TODO')
      assert.equal(run(box.project, 'new', 'Use Hono for HTTP').status, 1, 'duplicate slug refused')
      assert.equal(run(box.project, 'new', 'Second choice').stdout.trim(), '.docs/adr/0002-second-choice.md')
    } finally {
      box.cleanup()
    }
  })

  it('rejects a decided ADR with TODO or a bad Confidence', () => {
    const box = sandbox()
    try {
      const file = path.join(box.project, run(box.project, 'new', 'A choice').stdout.trim())
      const text = readFileSync(file, 'utf8').replace('status: proposed', 'status: accepted')
      assert.ok(problems(text).some((p) => /TODO/.test(p)))
      const good = filled(text)
      assert.deepEqual(problems(good), [])
      assert.ok(problems(good.replace('high, measured twice', 'sure')).some((p) => /Confidence/.test(p)))
    } finally {
      box.cleanup()
    }
  })

  it('eval 2: guards an accepted ADR and supersedes it by link, changing only the status line', () => {
    const box = sandbox()
    try {
      const file = path.join(box.project, run(box.project, 'new', 'Use Express').stdout.trim())
      const accepted = filled(readFileSync(file, 'utf8')).replace('status: proposed', 'status: accepted')
      writeFileSync(file, accepted)
      assert.equal(run(box.project, 'guard', file).status, 1)
      assert.equal(run(box.project, 'check').status, 0)
      const s = run(box.project, 'supersede', '1', 'Use Fastify')
      assert.equal(s.status, 0, s.stderr)
      const after = readFileSync(file, 'utf8')
      assert.equal(after.replace(/^status:.*$/m, ''), accepted.replace(/^status:.*$/m, ''))
      assert.match(after, /^status: superseded by \[ADR-0002\]\(0002-use-fastify\.md\)$/m)
      assert.match(
        readFileSync(path.join(box.project, '.docs/adr/0002-use-fastify.md'), 'utf8'),
        /Supersedes \[ADR-0001\]\(0001-use-express\.md\)/
      )
      assert.equal(run(box.project, 'supersede', '2', 'Again').status, 1, 'a proposed ADR is edited, not superseded')
    } finally {
      box.cleanup()
    }
  })

  it('uses the repository template and index when the folder has them', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, 'docs', 'adr')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        path.join(dir, 'template.md'),
        '---\nstatus: proposed\ndate: {{date}}\n---\n\n# {{title}}\n\n## Context and Problem Statement\n\nlocal\n'
      )
      const r = run(box.project, 'new', 'Local template', '--dir', dir, '--date', '2026-01-02')
      assert.equal(r.status, 0, r.stderr)
      assert.match(readFileSync(path.join(box.project, r.stdout.trim()), 'utf8'), /date: 2026-01-02[\s\S]*local/)
    } finally {
      box.cleanup()
    }
  })

  const MINIMAL =
    '---\nstatus: "{proposed | rejected | accepted | deprecated | superseded}"\ndate: {YYYY-MM-DD when the decision was last updated}\n---\n\n# {{title}}\n\n## Context and Problem Statement\n\nx\n\n## Considered Options\n\n* a\n\n## Decision Outcome\n\nb\n\n### Confidence\n\nTODO: high\n\n### Reopen when\n\nTODO\n\n### Exit plan\n\nTODO\n\n### Confirmation\n\nTODO\n'

  it('sets status and date over a template placeholder, and keeps the Supersedes link when the template has no More Information', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'adr')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'template.md'), MINIMAL)
      const first = path.join(box.project, run(box.project, 'new', 'Use Express', '--date', '2026-03-04').stdout.trim())
      const text = readFileSync(first, 'utf8')
      assert.match(text, /^status: proposed$/m)
      assert.match(text, /^date: 2026-03-04$/m)
      assert.doesNotMatch(readFileSync(path.join(dir, 'README.md'), 'utf8'), /\{proposed/)
      writeFileSync(first, filled(text).replace('status: proposed', 'status: accepted'))
      const s = run(box.project, 'supersede', '1', 'Use Fastify')
      assert.equal(s.status, 0, s.stderr)
      const next = readFileSync(path.join(dir, '0002-use-fastify.md'), 'utf8')
      assert.match(next, /## More Information\n\nSupersedes \[ADR-0001\]\(0001-use-express\.md\)/)
      assert.equal(run(box.project, 'check', path.join(dir, '0001-use-express.md')).status, 0)
      writeFileSync(path.join(dir, '0002-use-fastify.md'), next.replace(/Supersedes[^\n]*/, ''))
      const c = run(box.project, 'check', path.join(dir, '0002-use-fastify.md'))
      assert.equal(c.status, 1)
      assert.match(c.stderr, /no "Supersedes \[ADR-0001\]" link/)
    } finally {
      box.cleanup()
    }
  })

  it('rejects a status outside the five allowed ones', () => {
    assert.ok(problems('---\nstatus: "{proposed | accepted}"\n---\n\n# T\n').some((x) => /not one of/.test(x)))
    assert.ok(
      !problems('---\nstatus: superseded by [ADR-0002](0002-x.md)\n---\n\n# T\n').some((x) => /not one of/.test(x))
    )
  })

  it('stops when the index is a hand-written table without markers', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'adr')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'README.md'), '# ADRs\n\n| N | Title |\n| --- | --- |\n| 1 | x |\n')
      const r = run(box.project, 'new', 'Anything')
      assert.equal(r.status, 1)
      assert.match(r.stderr, /without the markers/)
      assert.equal((readFileSync(path.join(dir, 'README.md'), 'utf8').match(/\| --- \|/g) || []).length, 1)
    } finally {
      box.cleanup()
    }
  })
})
