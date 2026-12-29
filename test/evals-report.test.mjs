/*
 * This file tests `agent-skills eval results` (cli/lib/evals-report.mjs) on results files made by the summary of the
 * live eval itself: the newest run of every skill counts per agent, the order of several runs of one day, the
 * difference signs, what was estimated or not measured, the three outputs in both languages, a results file with a
 * wrong shape or behind a link refused, and the published page equal to the files it is made of.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { summarize, writeResults } from '../cli/lib/evals-live.mjs'
import {
  agentTotals,
  newestPerSkill,
  PUBLISHED_DIR,
  readResults,
  RESULTS_DOC,
  resultsMarkdown
} from '../cli/lib/evals-report.mjs'
import { loadSkills } from '../cli/lib/skills.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const usage = (input, usd) => ({ input, output: 0, usd })
const runOf = (skill, { ok = true, withSkill = usage(900, 0.02), without = usage(1000, 0.03) } = {}) => [
  { skill, kind: 'trigger', prompt: 'a', expected: true, ok: true },
  { skill, kind: 'trigger', prompt: 'b', expected: false, ok },
  { skill, kind: 'case', case: 1, prompt: 'c', ok: true, usage: withSkill },
  { skill, kind: 'case', case: 1, prompt: 'c', ok: false, baseline: true, usage: without }
]

function inFolder(work) {
  const box = sandbox()
  try {
    const dir = path.join(box.project, 'evals', 'results')
    const save = (agent, date, skills, version = '0.6.0') =>
      writeResults(dir, { ...summarize(skills.flat(), { agent, runs: 1, date }), version })
    const ask = (...args) => cli(['eval', 'results', ...args], { cwd: box.project, env: box.env })
    work({ box, dir, save, ask })
  } finally {
    box.cleanup()
  }
}

describe('eval results', () => {
  it('takes the newest run of every skill, per agent', () =>
    inFolder(({ dir, save }) => {
      save('claude', '2026-12-01', [runOf('commit', { ok: false }), runOf('task')], '0.5.0')
      for (let n = 0; n < 11; n++) save('claude', '2026-12-20', [runOf('commit', { ok: n === 10 })])
      save('codex', '2026-11-01', [runOf('commit', { withSkill: usage(3e6, null), without: usage(1e6, null) })])
      assert.ok(readdirSync(dir).includes('2026-12-20-claude-11.json'))
      const rows = newestPerSkill(readResults(dir))
      assert.deepEqual(
        rows.map((r) => [r.agent, r.skill, r.date, r.version, r.prompts.passed, r.tokenDelta, r.costEstimated]),
        [
          ['claude', 'commit', '2026-12-20', '0.6.0', 2, -100, false],
          ['claude', 'task', '2026-12-01', '0.5.0', 2, -100, false],
          ['codex', 'commit', '2026-11-01', '0.6.0', 2, 2000000, true]
        ]
      )
      const [claude] = agentTotals(rows)
      assert.deepEqual([claude.passed, claude.total, claude.passRate, claude.tokenDelta], [6, 6, 100, -100])
    }))

  it('prints a table, the rows as JSON and the page to publish', () =>
    inFolder(({ save, ask }) => {
      save('claude', '2026-12-20', [runOf('commit'), runOf('task', { withSkill: null })])
      save('gemini', '2026-12-21', [runOf('commit', { withSkill: usage(2e6, null) })])
      const table = ask()
      assert.equal(table.code, 0)
      assert.match(
        table.stdout,
        /^claude: 6 of 6 prompts and cases passed \(100%\); per case -100 tokens, -0\.0100 USD/
      )
      assert.match(table.stdout, /^ {2}commit +2\/2 +1\/1 +0\/1 +-100 +-0\.0100 +1 +0\.6\.0 +2026-12-20$/m)
      assert.match(table.stdout, /^ {2}task +2\/2 +1\/1 +0\/1 +- +- +1 +0\.6\.0 +2026-12-20$/m)
      assert.match(table.stdout, /^ {2}commit +2\/2 +1\/1 +0\/1 +\+1999000 +~\+/m)
      assert.match(table.stdout, /Not measured yet: \d+ of \d+ skills\.\n$/)
      assert.match(ask('--lang', 'pl').stdout, /zaliczone 6 z 6 zapytań i przypadków/)
      const rows = JSON.parse(ask('--json', '--lang', 'pl').stdout)
      assert.deepEqual([rows.length, rows[0].skill, rows[0].withoutSkill], [3, 'commit', { passed: 0, total: 1 }])
      const page = ask('--markdown', '--lang', 'pl').stdout
      assert.match(page, /^# Live eval results\n/)
      assert.match(page, /^\| commit \| 2\/2 \| 1\/1 \| 0\/1 \| -100 \| -0\.0100 \| 1 \| 0\.6\.0 \| 2026-12-20 \|$/m)
      assert.match(page, /^Not measured yet \(\d+ of \d+\): .*\bwriting\.$/m)
    }))

  it('says how to get results when there are none', () =>
    inFolder(({ ask }) => {
      const none = ask('--markdown')
      assert.equal(none.code, 1)
      assert.match(none.stdout, /^no results of a live eval in evals\/results\. A person starts one:/)
      assert.match(ask('--out', 'x', '--lang', 'pl').stdout, /^brak wyników ewaluacji na żywo w x\./)
      assert.deepEqual(JSON.parse(ask('--json').stdout), [])
    }))

  it('refuses a file of another shape and names it, and passes by other files', () =>
    inFolder(({ dir, save, ask }) => {
      save('claude', '2026-12-20', [runOf('commit')])
      const name = '2026-12-20-claude.json'
      const good = JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
      const first = good.skills[0]
      writeFileSync(path.join(dir, 'notes.json'), 'not JSON')
      assert.equal(ask().code, 0)
      for (const [data, reason] of [
        ['{', /not valid JSON/],
        [[], /not a JSON object/],
        [{ ...good, agent: 'codex' }, /"agent" must be claude/],
        [{ ...good, date: '2026-12-21' }, /"date" must be 2026-12-20/],
        [{ ...good, runs: 0 }, /"runs" must be/],
        [{ ...good, version: '1 | <script>' }, /"version" must be/],
        [{ ...good, skills: {} }, /"skills" must be a list/],
        [{ ...good, skills: [{ ...first, skill: 'a | b' }] }, /a skill without a valid name/],
        [{ ...good, skills: [{ ...first, prompts: { passed: 3, total: 2 } }] }, /commit: prompts and cases need/],
        [{ ...good, skills: [{ ...first, tokens: { delta: '<b>' } }] }, /commit: tokens need a "delta"/],
        [{ ...good, skills: [{ ...first, cost: undefined }] }, /commit: cost needs a "delta"/]
      ]) {
        writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data))
        const r = ask()
        assert.equal(r.code, 1)
        assert.match(r.stderr, /2026-12-20-claude\.json is not a results file of a live eval: /)
        assert.match(r.stderr, reason)
      }
    }))

  it(
    'does not follow a link',
    { skip: process.platform === 'win32' ? 'symbolic links need rights on Windows' : false },
    () =>
      inFolder(({ box, dir, ask }) => {
        mkdirSync(dir, { recursive: true })
        writeFileSync(path.join(box.dir, 'outside.json'), '{}')
        symlinkSync(path.join(box.dir, 'outside.json'), path.join(dir, '2026-12-20-claude.json'))
        assert.match(ask().stderr, /not a plain file/)
      })
  )

  it('keeps the published page equal to the published files', () => {
    const page = path.join(REPO, ...RESULTS_DOC.split('/'))
    const rows = newestPerSkill(readResults(path.join(REPO, ...PUBLISHED_DIR.split('/'))))
    assert.equal(existsSync(page), rows.length > 0, `${RESULTS_DOC} and ${PUBLISHED_DIR}/ go together`)
    if (!rows.length) return
    const names = loadSkills(REPO).map((s) => s.name)
    assert.equal(readFileSync(page, 'utf8'), resultsMarkdown(rows, { names }))
  })
})
