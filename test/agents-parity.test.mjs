/*
 * Parity with the front-end pack: every agent dawidolko/frontend-skills supports (17, its README's "Supported agents")
 * gets agent-skills in one sandbox. Agents with a skills folder get the skills from `install --target all`; Amazon Q
 * (alias of Kiro) and Aider, which read no skills folder, get the AGENTS.md pointer `agent-files` writes.
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { ALIASES, NO_SKILL_TARGETS, readerDirs, TARGETS } from '../cli/lib/adapters.mjs'
import { resolveTargetList } from '../cli/lib/installer.mjs'
import { cli, sandbox } from './helpers.mjs'

const FRONTEND_SKILLS_AGENTS = [
  'claude',
  'codex',
  'cursor',
  'copilot',
  'gemini',
  'antigravity',
  'devin',
  'opencode',
  'cline',
  'zed',
  'junie',
  'kiro',
  'augment',
  'trae',
  'continue',
  'amazonq',
  'aider'
]

const POINTERS = { amazonq: '.amazonq/rules/agents.md', aider: '.aider.conf.yml' }

describe('the 17 agents of the front-end pack', () => {
  it('every one is accepted by --target, as a target, an alias or a named-only target', () => {
    assert.equal(new Set(FRONTEND_SKILLS_AGENTS).size, 17)
    for (const id of FRONTEND_SKILLS_AGENTS) {
      const r = resolveTargetList(id)
      assert.equal(r.targets.length, 1, id)
      assert.ok(TARGETS.includes(r.targets[0]) || NO_SKILL_TARGETS.includes(r.targets[0]), id)
    }
  })

  it('one sandbox: install --target all and agent-files give each agent the skills or AGENTS.md', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'AGENTS.md'), '# Project\n')
      const inst = cli(['install', '--target', 'all', '--project', box.project, '--skills', 'task', '--no-detect'], {
        env: box.env
      })
      assert.equal(inst.code, 0, inst.out)
      const files = cli(['agent-files', '--project', box.project, '--agents', Object.keys(POINTERS).join(',')], {
        env: box.env
      })
      assert.equal(files.code, 0, files.out)

      for (const id of FRONTEND_SKILLS_AGENTS) {
        const target = ALIASES[id] || id
        if (!NO_SKILL_TARGETS.includes(target)) {
          const dirs = readerDirs(target, { scope: 'project', root: box.project, env: box.env })
          const seen = dirs.some((d) => existsSync(path.join(d, 'task', 'SKILL.md')))
          assert.ok(seen, `${id} finds the task skill in one of ${dirs.join(', ')}`)
        }
        if (POINTERS[id]) {
          const pointer = readFileSync(path.join(box.project, ...POINTERS[id].split('/')), 'utf8')
          assert.match(pointer, /AGENTS\.md/, `${id} is pointed at AGENTS.md`)
        }
      }
    } finally {
      box.cleanup()
    }
  })
})
