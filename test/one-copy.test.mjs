/*
 * One copy per agent: installs into a temporary home and project and counts, from the reader table of
 * cli/lib/adapters.mjs, how often each agent sees each skill; doctor warns when one sees a skill twice.
 * Cursor and Copilot in VS Code read both ~/.claude/skills and ~/.agents/skills (vendor pages, 2026-11-11), so with
 * Claude and an .agents reader both installed they see two copies; Devin reads ~/.kiro/skills too, so with Kiro and an
 * .agents reader both installed it sees two; those cases are asserted as warnings, not hidden. Kiro, Cline, Continue
 * and Trae get a copy of their own, and Cline, Continue and Augment reuse .claude/skills of a project.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { allReaderDirs, skillVisibility, TARGETS } from '../cli/lib/adapters.mjs'
import { install } from '../cli/lib/installer.mjs'
import { loadSkills } from '../cli/lib/skills.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const SKILLS = loadSkills(REPO).map((s) => s.name)
const ONE_COPY_SET = ['claude', 'codex', 'gemini', 'opencode', 'devin']

function withInstall(targets, run, { scope = 'user' } = {}) {
  const box = sandbox()
  try {
    writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
    const result = install({ targets, scope, project: box.project, env: box.env })
    assert.equal(result.skipped, 0, result.lines.join('\n'))
    return run(box, skillVisibility({ agents: [...TARGETS, 'roo'], project: box.project, env: box.env }))
  } finally {
    box.cleanup()
  }
}

const assertOnce = (seen, agents) => {
  for (const agent of agents) {
    assert.equal(seen[agent].skills, SKILLS.length, `${agent} sees every skill`)
    for (const name of SKILLS) assert.equal(seen[agent].counts[name], 1, `${agent} sees ${name} once`)
    assert.deepEqual(seen[agent].duplicates, [], agent)
  }
}

describe('reader table', () => {
  it('names folders for each agent, the project ones only with a project', () => {
    const box = sandbox()
    try {
      for (const agent of TARGETS) {
        const user = allReaderDirs(agent, { env: box.env })
        const both = allReaderDirs(agent, { env: box.env, project: box.project })
        assert.ok(user.length >= 1, agent)
        assert.ok(both.length > user.length, agent)
        assert.ok(
          user.every((d) => d.startsWith(box.home)),
          agent
        )
      }
      assert.deepEqual(allReaderDirs('windsurf', { env: box.env }), allReaderDirs('devin', { env: box.env }))
    } finally {
      box.cleanup()
    }
  })
})

describe('one copy per agent', () => {
  it(`the default install (${ONE_COPY_SET.join(', ')}) shows each skill once to each of them`, () => {
    withInstall(ONE_COPY_SET, (box, seen) => {
      assertOnce(seen, ONE_COPY_SET)
      assert.ok(existsSync(path.join(box.home, '.claude/skills/task')))
      assert.ok(existsSync(path.join(box.home, '.agents/skills/task')))
      assert.equal(existsSync(path.join(box.project, '.agents')), false, 'no copy in the project (ADR 0044)')
      assert.equal(existsSync(path.join(box.project, '.claude')), false, 'no copy in the project (ADR 0044)')
    })
  })

  it('without Claude, the .agents readers share one copy; Devin also reads the Kiro copy', () => {
    const rest = TARGETS.filter((t) => t !== 'claude')
    withInstall(rest, (box, seen) => {
      assertOnce(
        seen,
        rest.filter((t) => t !== 'devin')
      )
      assert.equal(seen.devin.duplicates.length, SKILLS.length)
      assert.deepEqual(seen.devin.duplicates[0].dirs.map((d) => path.relative(box.home, d)).sort(), [
        path.join('.agents', 'skills'),
        path.join('.kiro', 'skills')
      ])
      assert.equal(existsSync(path.join(box.home, '.claude')), false)
    })
  })

  for (const own of ['kiro', 'cline', 'continue', 'trae']) {
    it(`${own} gets its own copy at user scope and sees each skill once`, () => {
      withInstall([own], (box, seen) => {
        assertOnce(seen, [own])
        assert.ok(existsSync(path.join(box.home, `.${own}`, 'skills', 'task', 'SKILL.md')))
        assert.equal(existsSync(path.join(box.home, '.agents')), false)
      })
    })
  }

  for (const reader of ['junie', 'augment', 'zed', 'roo']) {
    it(`${reader} reads the shared ~/.agents/skills copy`, () => {
      withInstall([reader], (box, seen) => {
        assertOnce(seen, [reader])
        assert.ok(existsSync(path.join(box.home, '.agents', 'skills', 'task', 'SKILL.md')))
      })
    })
  }

  for (const reuser of ['cline', 'continue', 'augment']) {
    it(`project scope: ${reuser} reuses .claude/skills instead of a copy of its own`, () => {
      withInstall(
        ['claude', reuser],
        (box, seen) => {
          assertOnce(seen, ['claude', reuser])
          assert.equal(existsSync(path.join(box.project, `.${reuser}`)), false)
          assert.equal(existsSync(path.join(box.project, '.agents')), false)
        },
        { scope: 'project' }
      )
    })
  }

  for (const other of ['codex', 'cursor', 'gemini', 'opencode', 'devin']) {
    it(`claude with ${other} shows each skill once to both`, () => {
      withInstall(['claude', other], (box, seen) => {
        assertOnce(seen, ['claude', other])
        if (other === 'cursor' || other === 'opencode')
          assert.equal(existsSync(path.join(box.home, '.agents')), false, `${other} reuses ~/.claude/skills`)
      })
    })
  }

  it('project scope: Cursor reuses .claude/skills of the project instead of a second copy', () => {
    withInstall(
      ['claude', 'cursor'],
      (box, seen) => {
        assertOnce(seen, ['claude', 'cursor'])
        assert.equal(existsSync(path.join(box.project, '.agents')), false)
      },
      { scope: 'project' }
    )
  })

  it('the legacy Windsurf target keeps its own shared copy (the old app may not read .claude/skills)', () => {
    const box = sandbox()
    try {
      const r = install({ targets: ['claude', 'windsurf'], scope: 'project', project: box.project, env: box.env })
      assert.equal(r.skipped, 0)
      assert.ok(existsSync(path.join(box.project, '.agents/skills/task/SKILL.md')))
      assert.ok(existsSync(path.join(box.project, '.windsurf/workflows/task.md')))
    } finally {
      box.cleanup()
    }
  })

  it('--target all: Cursor and Copilot see two copies (they read ~/.claude/skills too), Devin too (~/.kiro/skills); the rest see one', () => {
    withInstall(TARGETS, (box, seen) => {
      assertOnce(
        seen,
        TARGETS.filter((t) => !['cursor', 'copilot', 'devin'].includes(t))
      )
      assert.equal(seen.devin.duplicates.length, SKILLS.length)
      for (const agent of ['cursor', 'copilot']) {
        assert.equal(seen[agent].duplicates.length, SKILLS.length, agent)
        assert.deepEqual(seen[agent].duplicates[0].dirs.map((d) => path.relative(box.home, d)).sort(), [
          path.join('.agents', 'skills'),
          path.join('.claude', 'skills')
        ])
      }
    })
  })
})

function bare() {
  const box = sandbox()
  const empty = path.join(box.dir, 'empty-bin')
  mkdirSync(empty)
  box.env = { ...box.env, PATH: empty }
  return box
}

describe('doctor and duplicates', () => {
  it('reports no duplicate after the default install', () => {
    const box = bare()
    try {
      const r = cli(['install', '--target', ONE_COPY_SET.join(',')], { env: box.env })
      assert.equal(r.code, 0, r.out)
      const report = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout)
      assert.deepEqual(report.warnings, [])
      for (const agent of ONE_COPY_SET) assert.equal(report.visibility[agent].skills, SKILLS.length, agent)
    } finally {
      box.cleanup()
    }
  })

  it('warns when one agent sees a skill twice', () => {
    const box = bare()
    try {
      assert.equal(cli(['install', '--target', 'cursor', '--skills', 'task,commit'], { env: box.env }).code, 0)
      assert.equal(cli(['install', '--target', 'claude', '--skills', 'task,commit'], { env: box.env }).code, 0)
      const report = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout)
      assert.equal(report.warnings.length, 1, report.warnings.join('\n'))
      assert.match(report.warnings[0], /^Cursor sees 2 skill\(s\) twice \(~\/\.agents\/skills \+ ~\/\.claude\/skills\)/)
      const text = cli(['doctor', '--project', box.project], { env: box.env }).stdout
      assert.match(text, /Warnings\n {2}- Cursor sees 2 skill\(s\) twice/)
    } finally {
      box.cleanup()
    }
  })
})
