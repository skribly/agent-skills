/*
 * Tests of the docs-sync skill script: the rule is read live from rules.md, a user-visible change needs both language
 * files with equal keys, .docs/ and CHANGELOG.md, and a change nobody sees needs nothing.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  changedFiles,
  evaluate,
  flatten,
  hygiene,
  listedSteps,
  staleLists,
  stepDone,
  isLang as isLangFile,
  isVisible,
  readRule
} from '../skills/docs-sync/scripts/docs-sync.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'docs-sync', 'scripts', 'docs-sync.mjs')
const RULES = [
  '## 3. Rules',
  '',
  '- **Other.** Not this.',
  '- **Docs move with the code.** A change a user can see updates in the same merge:',
  '  the language files and the changelog.',
  '- **Next.** Not this either.',
  ''
].join('\n')

function repo(box) {
  const g = (...a) => spawnSync('git', a, { cwd: box.project, encoding: 'utf8', env: box.env })
  const put = (f, body) => {
    mkdirSync(path.dirname(path.join(box.project, f)), { recursive: true })
    writeFileSync(path.join(box.project, f), body)
  }
  g('init', '-q', '-b', 'develop')
  put('locales/en.json', '{"a":"A","b":{"c":"C"}}')
  put('locales/pl.json', '{"a":"A","b":{"c":"C"}}')
  put('CHANGELOG.md', '# Changelog\n')
  put('src/pages/index.ts', 'one')
  g('add', 'locales/en.json', 'locales/pl.json', 'CHANGELOG.md', 'src/pages/index.ts')
  g('commit', '-q', '-m', 'init')
  return { g, put }
}
const status = (rs, name) => rs.find((r) => r.name === name)?.status

describe('docs-sync script', () => {
  it('reads the rule bullet with its wrapped line and nothing else', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'rules.md'), RULES)
      const rule = readRule(dir)
      assert.match(rule, /the language files and the changelog/)
      assert.doesNotMatch(rule, /Not this/)
    } finally {
      box.cleanup()
    }
  })

  it('classifies visible files and flattens keys', () => {
    assert.ok(isVisible('src/pages/a.ts'))
    assert.ok(!isVisible('src/pages/a.test.ts'))
    assert.ok(!isVisible('test/a.mjs'))
    assert.ok(!isVisible('README.md'))
    assert.ok(isVisible('locales/pl.json'))
    assert.ok(!isLangFile('skills/i18n/scripts/i18n.mjs'))
    assert.ok(isLangFile('src/i18n/pl/common.json'))
    assert.deepEqual(flatten({ a: 1, b: { c: 2 } }), ['a', 'b.c'])
  })

  it('fails a visible change without pl, .docs and changelog, and passes once complete', () => {
    const box = sandbox()
    try {
      const { g, put } = repo(box)
      put('src/pages/index.ts', 'two')
      put('locales/en.json', '{"a":"A","b":{"c":"C"},"d":"D"}')
      let rs = evaluate(box.project, changedFiles(box.project, 'develop'))
      assert.equal(status(rs, 'language files (pl and en)'), 'FAIL')
      assert.equal(status(rs, '.docs/ updated'), 'FAIL')
      assert.equal(status(rs, 'CHANGELOG.md updated'), 'FAIL')
      assert.equal(status(rs, 'docs page'), 'manual')
      put('locales/pl.json', '{"a":"A","b":{"c":"C"}}')
      rs = evaluate(box.project, changedFiles(box.project, 'develop'))
      assert.equal(status(rs, 'language keys match'), 'FAIL')
      put('locales/pl.json', '{"a":"A","b":{"c":"C"},"d":"D"}')
      put('.docs/pages/settings.md', 'x')
      put('CHANGELOG.md', '# Changelog\n- x\n')
      rs = evaluate(box.project, changedFiles(box.project, 'develop'))
      assert.deepEqual(
        rs.filter((r) => r.status === 'FAIL'),
        []
      )
      const cli = spawnSync(process.execPath, [SCRIPT, 'check', '--repo', box.project], { encoding: 'utf8' })
      assert.equal(cli.status, 0, cli.stdout + cli.stderr)
      void g
    } finally {
      box.cleanup()
    }
  })

  it('requires nothing for a change nobody sees', () => {
    const box = sandbox()
    try {
      const { put } = repo(box)
      put('test/a.test.mjs', 'x')
      const rs = evaluate(box.project, changedFiles(box.project, 'develop'))
      assert.deepEqual(
        rs.map((r) => r.status),
        ['n/a']
      )
    } finally {
      box.cleanup()
    }
  })

  it('does not take a code folder named i18n for language files', () => {
    const box = sandbox()
    try {
      const g = (...a) => spawnSync('git', a, { cwd: box.project, encoding: 'utf8', env: box.env })
      g('init', '-q', '-b', 'develop')
      mkdirSync(path.join(box.project, 'skills/i18n/scripts'), { recursive: true })
      writeFileSync(path.join(box.project, 'skills/i18n/scripts/i18n.mjs'), 'one')
      g('add', 'skills/i18n/scripts/i18n.mjs')
      g('commit', '-q', '-m', 'init')
      writeFileSync(path.join(box.project, 'skills/i18n/scripts/i18n.mjs'), 'two')
      const rs = evaluate(box.project, changedFiles(box.project, 'develop'))
      assert.equal(status(rs, 'language files'), 'n/a')
    } finally {
      box.cleanup()
    }
  })

  it('prints the finished-work rule after the docs rule when the plan has it', () => {
    const box = sandbox()
    try {
      const dir = path.join(box.project, '.docs', 'plan')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        path.join(dir, 'rules.md'),
        `${RULES}- **Finished work leaves the TODO (owner).** Move it to the archive.\n`
      )
      assert.match(readRule(dir, 'Finished work leaves the TODO'), /Move it to the archive/)
      assert.equal(readRule(dir, 'Nothing like it'), null)
      const r = spawnSync(process.execPath, [SCRIPT, 'rule', '--plan', dir], { encoding: 'utf8', env: box.env })
      assert.match(r.stdout, /language files and the changelog[\s\S]*Move it to the archive/)
    } finally {
      box.cleanup()
    }
  })

  it('flags TODO, ROADMAP and PLAN files outside .docs and allows the generated places', () => {
    const files = [
      'TODO.md',
      'docs/Roadmap.md',
      'notes/project-plan.txt',
      '.docs/TODO.md',
      '.docs/plan/steps/F11.md',
      '.docs/archive/2026-11-11-ROADMAP.md',
      '.docs/PLAN.md',
      '.docs/adr/0002-plan-format.md',
      'test/plan-step.test.mjs',
      'docs/explanation.md',
      'src/todo.ts'
    ]
    assert.deepEqual(staleLists(files), ['TODO.md', 'docs/Roadmap.md', 'notes/project-plan.txt', '.docs/PLAN.md'])
  })

  it('reads the steps a generated TODO lists and which of them the plan marks as done', () => {
    const todo = [
      '# X: TODO',
      '',
      '## Steps and waves that touch this repository',
      '',
      '- F10: Housekeeping (`a`)',
      '- F11: Ground (`b`)',
      '- W14: Wave (`c`)',
      '',
      '## Brief',
      '',
      '- F19: not a listed step',
      ''
    ].join('\r\n')
    assert.deepEqual(listedSteps(todo), ['F10', 'F11', 'W14'])
    const box = sandbox()
    try {
      const steps = path.join(box.project, 'steps')
      mkdirSync(steps, { recursive: true })
      writeFileSync(path.join(steps, 'F10.md'), '- [x] F10-T01 [build] **A.**\r\n- [x] F10-T02 [build] **B.**\r\n')
      writeFileSync(path.join(steps, 'F11.md'), '- [x] F11-T01 [build] **A.**\n- [ ] F11-T02 [build] **B.**\n')
      writeFileSync(path.join(steps, 'W14-A.md'), '- [x] W14-A-T01 [build] **A.**\n')
      writeFileSync(path.join(steps, 'W14-B.md'), '- [x] W14-B-T01 [build] **A.**\n- [~] W14-B-T02 [build] **B.**\n')
      assert.equal(stepDone(box.project, 'F10'), true)
      assert.equal(stepDone(box.project, 'F11'), false)
      assert.equal(stepDone(box.project, 'W14'), false)
      assert.equal(stepDone(box.project, 'F17'), false, 'no step file is not done')
    } finally {
      box.cleanup()
    }
  })

  it('check fails on a stray list file and on a TODO that still lists a done step, and passes when clean', () => {
    const box = sandbox()
    try {
      const { g, put } = repo(box)
      const plan = path.join(box.project, '_plan')
      mkdirSync(path.join(plan, 'steps'), { recursive: true })
      writeFileSync(path.join(plan, 'rules.md'), RULES)
      writeFileSync(path.join(plan, 'steps', 'F10.md'), '- [x] F10-T01 [build] **A.**\n')
      writeFileSync(path.join(plan, 'steps', 'F11.md'), '- [x] F11-T01 [build] **A.**\n- [ ] F11-T02 [build] **B.**\n')
      put('.docs/TODO.md', '## Steps and waves that touch this repository\n\n- F11: Ground (`b`)\n')
      g('add', '.docs/TODO.md')
      g('commit', '-q', '-m', 'todo')
      let rs = hygiene(box.project, plan)
      assert.deepEqual(
        rs.map((r) => r.status),
        ['pass', 'pass']
      )
      put(
        '.docs/TODO.md',
        '## Steps and waves that touch this repository\n\n- F10: Housekeeping (`a`)\n- F11: Ground (`b`)\n'
      )
      put('docs/ROADMAP.md', 'old')
      rs = hygiene(box.project, plan)
      assert.equal(rs[0].status, 'FAIL')
      assert.match(rs[0].detail, /docs\/ROADMAP\.md/)
      assert.equal(rs[1].status, 'FAIL')
      assert.match(rs[1].detail, /^F10 done in the plan/)
      assert.equal(hygiene(box.project, null)[1].status, 'manual')
      const run = spawnSync(process.execPath, [SCRIPT, 'check', '--repo', box.project, '--plan', plan], {
        encoding: 'utf8',
        env: box.env
      })
      assert.equal(run.status, 1)
      assert.match(run.stdout, /FAIL\s+no TODO, ROADMAP or PLAN file outside \.docs\/archive\//)
      assert.match(run.stdout, /FAIL\s+\.docs\/TODO\.md lists no finished step/)
    } finally {
      box.cleanup()
    }
  })

  it('check is n/a for the TODO line when the repository has no .docs/TODO.md', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.deepEqual(
        hygiene(box.project, null).map((r) => r.status),
        ['pass', 'n/a']
      )
    } finally {
      box.cleanup()
    }
  })
})
