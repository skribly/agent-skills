/*
 * Tests of the plan-step skill script: it reads the template from a plan's agents.md section 23.6 at run time,
 * scaffolds the shape, appends tasks with stable ids and checks headings, ids and Check lines.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { addTask, check, FILL, parseTasks, readTemplate, scaffold } from '../skills/plan-step/scripts/plan-step.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'plan-step', 'scripts', 'plan-step.mjs')
const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })

const AGENTS = [
  '# Agents',
  '',
  '### 23.6 Work package template',
  '',
  '```',
  '# <id>: <name>',
  'Status, Track, Needs, Repositories, Decisions used',
  '## Goal',
  '## Out of scope',
  '## Read first',
  '## Tasks            (- [ ] <id>-T01 [model] title)',
  '## Owner actions    (exact commands)',
  '## Verification',
  '## Done when',
  '## Risks and fallbacks',
  '```',
  ''
].join('\n')

function plan(box) {
  const dir = path.join(box.project, '.docs', 'plan')
  mkdirSync(path.join(dir, 'steps'), { recursive: true })
  writeFileSync(path.join(dir, 'agents.md'), AGENTS)
  return dir
}

const fill = (text) =>
  text.replaceAll(`${FILL} command and expected result`, '`npm test` exits 0').replaceAll(FILL, 'filled in')

describe('plan-step script', () => {
  it('reads the headings from section 23.6 at run time', () => {
    const box = sandbox()
    try {
      const t = readTemplate(plan(box))
      assert.deepEqual(t.headings, [
        'Goal',
        'Out of scope',
        'Read first',
        'Tasks',
        'Owner actions',
        'Verification',
        'Done when',
        'Risks and fallbacks'
      ])
      assert.deepEqual(t.header, ['Status', 'Track', 'Needs', 'Repositories', 'Decisions used'])
    } finally {
      box.cleanup()
    }
  })

  it('scaffolds, refuses unfilled files, passes when filled, and never overwrites', () => {
    const box = sandbox()
    try {
      const dir = plan(box)
      const out = path.join(dir, 'steps', 'F19.md')
      assert.equal(run(box.project, 'template', 'F19', 'Status page', '--out', out).status, 0)
      assert.equal(run(box.project, 'check', out).status, 1, 'placeholders remain')
      assert.equal(run(box.project, 'template', 'F19', 'Again', '--out', out).status, 1, 'no overwrite')
      writeFileSync(out, fill(readFileSync(out, 'utf8')))
      const r = run(box.project, 'check', out)
      assert.equal(r.status, 0, r.stderr)
    } finally {
      box.cleanup()
    }
  })

  it('adds tasks with the next free id and keeps gaps', () => {
    const box = sandbox()
    try {
      const dir = plan(box)
      const text = fill(scaffold(dir, 'F19', 'Demo')).replace('F19-T01 [build]', 'F19-T04 [build]')
      const r = addTask(text, 'mech', 'Last one.')
      assert.equal(r.id, 'F19-T05')
      assert.deepEqual(
        parseTasks(r.text).map((t) => t.id),
        ['F19-T04', 'F19-T05']
      )
      assert.ok(r.text.indexOf('F19-T05') < r.text.indexOf('## Owner actions'))
      assert.throws(() => addTask(text, 'wizard', 'x'))
      const dropped = r.text.replace(/- \[ \] F19-T05 \[mech\] \*\*/, '- [x] F19-T05 [mech] **Dropped: ')
      assert.equal(addTask(dropped, 'mech', 'Next.').id, 'F19-T06')
    } finally {
      box.cleanup()
    }
  })

  it('reports order, id and Check problems', () => {
    const box = sandbox()
    try {
      const dir = plan(box)
      const good = fill(scaffold(dir, 'F19', 'Demo'))
      const swapped = good
        .replace('## Goal', '## TMP')
        .replace('## Out of scope', '## Goal')
        .replace('## TMP', '## Out of scope')
      assert.ok(check(swapped, dir, 'F19').some((e) => /out of order/.test(e)))
      assert.ok(check(good.replace(/ {2}Check:.*\n/, ''), dir, 'F19').some((e) => /no "Check:"/.test(e)))
      assert.ok(check(good, dir, 'F18').some((e) => /differs from the file name/.test(e)))
      assert.ok(check(good.replace('[build]', '[wizard]'), dir, 'F19').some((e) => /model/.test(e)))
    } finally {
      box.cleanup()
    }
  })
})
