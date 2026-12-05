/*
 * The adapters added from the 2026-11 skills survey, each in its own sandbox: Kiro (and the amazonq alias with the
 * Amazon Q rule pointer), Junie, Augment, Cline, Continue, Trae and Zed through install, Roo Code only by name
 * (archived), Aider through the `read:` line agent-files writes, and the Continue and Trae pointers.
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { AGENTS, readerDirs, SKILL_READERS, TARGETS } from '../cli/lib/adapters.mjs'
import { install, resolveTargetList, uninstall } from '../cli/lib/installer.mjs'
import { cli, sandbox } from './helpers.mjs'

const NEW = {
  kiro: '.kiro/skills',
  junie: '.agents/skills',
  augment: '.agents/skills',
  cline: '.cline/skills',
  continue: '.continue/skills',
  trae: '.trae/skills',
  zed: '.agents/skills'
}

const inBox = (run) => {
  const box = sandbox()
  try {
    return run(box)
  } finally {
    box.cleanup()
  }
}

describe('new agents: one sandbox per adapter', () => {
  for (const [target, folder] of Object.entries(NEW)) {
    for (const scope of ['project', 'user']) {
      it(`${target} (${scope}) installs into ${folder} and uninstall leaves nothing`, () =>
        inBox((box) => {
          const base = scope === 'user' ? box.home : box.project
          const r = install({ targets: [target], scope, project: box.project, skills: ['task'], env: box.env })
          assert.equal(r.skipped, 0, r.lines.join('\n'))
          assert.ok(existsSync(path.join(base, ...folder.split('/'), 'task', 'SKILL.md')), r.lines.join('\n'))
          const reads = readerDirs(target, { scope, root: box.project, env: box.env })
          assert.ok(reads.includes(path.join(base, ...folder.split('/'))), `${target} reads ${folder}`)
          uninstall({ targets: [target], scope, project: box.project, env: box.env })
          assert.equal(existsSync(path.join(base, ...folder.split('/'), 'task')), false)
        }))
    }
  }

  it('every new target is in --target all and has a label, a reader entry and a source', () => {
    for (const t of Object.keys(NEW)) {
      assert.ok(TARGETS.includes(t), t)
      assert.ok(AGENTS[t].label, t)
      assert.match(SKILL_READERS[t].source, /^https:\/\//, t)
    }
    assert.ok(!TARGETS.includes('roo') && !TARGETS.includes('aider'), 'roo and aider only by name')
  })

  it('amazonq is an alias of kiro with a notice', () => {
    const r = resolveTargetList('amazonq')
    assert.deepEqual(r.targets, ['kiro'])
    assert.match(r.notices[0], /Kiro CLI/)
  })

  it('roo is accepted by name only, marked archived, and gets the shared copy', () =>
    inBox((box) => {
      const r = resolveTargetList('roo')
      assert.deepEqual(r.targets, ['roo'])
      assert.match(r.notices[0], /archived on 2026-05-15/)
      assert.match(AGENTS.roo.legacy, /archived/)
      install({ targets: ['roo'], scope: 'project', project: box.project, skills: ['task'], env: box.env })
      assert.ok(existsSync(path.join(box.project, '.agents/skills/task/SKILL.md')))
    }))

  it('aider installs no skill folder and points to agent-files', () =>
    inBox((box) => {
      const r = cli(['install', '--target', 'aider', '--project', box.project, '--skills', 'task', '--no-detect'], {
        env: box.env
      })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /Aider has no skills folder/)
      assert.equal(existsSync(path.join(box.project, '.agents')), false)
    }))
})

describe('new agents: instruction pointers on request', () => {
  it('writes the Amazon Q, Continue, Aider and Trae pointers and checks them', () =>
    inBox((box) => {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      const r = cli(['agent-files', '--project', box.project, '--agents', 'amazonq,continue,aider,trae'], {
        env: box.env
      })
      assert.equal(r.code, 0, r.out)
      const read = (rel) => readFileSync(path.join(box.project, rel), 'utf8')
      assert.match(read('.amazonq/rules/agents.md'), /\[AGENTS\.md\]\(\.\.\/\.\.\/AGENTS\.md\)/)
      assert.match(read('.trae/rules/agents.md'), /\[AGENTS\.md\]\(\.\.\/\.\.\/AGENTS\.md\)/)
      assert.match(read('.continue/rules/agents.md'), /^---\nname: AGENTS\.md\n.*\nalwaysApply: true\n---\n/s)
      assert.match(
        read('.aider.conf.yml'),
        /^# Generated from AGENTS\.md by agent-skills agent-files.*\nread: AGENTS\.md\n$/s
      )
      const check = cli(['agent-files', '--project', box.project, '--check'], { env: box.env })
      assert.equal(check.code, 0, check.out)
    }))

  it('keeps a hand-written .aider.conf.yml', () =>
    inBox((box) => {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      writeFileSync(path.join(box.project, '.aider.conf.yml'), 'model: local\n')
      cli(['agent-files', '--project', box.project, '--agents', 'aider'], { env: box.env })
      assert.equal(readFileSync(path.join(box.project, '.aider.conf.yml'), 'utf8'), 'model: local\n')
    }))

  it('copies project skills into an own folder only for the agents named', () =>
    inBox((box) => {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      cli(['agent-files', '--project', box.project, '--skills', 'task'], { env: box.env })
      assert.equal(existsSync(path.join(box.project, '.kiro')), false)
      const r = cli(['agent-files', '--project', box.project, '--skills', 'task', '--agents', 'kiro'], {
        env: box.env
      })
      assert.equal(r.code, 0, r.out)
      assert.ok(existsSync(path.join(box.project, '.kiro/skills/task/SKILL.md')))
    }))
})
