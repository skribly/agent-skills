/*
 * Side-effect skills (they commit, push, post or merge) run only when the person asks: the list in MANUAL_SKILLS is
 * enforced by manifest --check, Codex gets agents/openai.yaml with allow_implicit_invocation: false, and every
 * installed copy, also at user scope where other skills are linked, carries disable-model-invocation (Claude Code,
 * Cursor, OpenCode, Zed, VS Code Copilot) and Devin's triggers: [user]; the source SKILL.md keeps the portable keys.
 */

import assert from 'node:assert/strict'
import { cpSync, existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { withManualFields } from '../cli/lib/adapters.mjs'
import { install, sync } from '../cli/lib/installer.mjs'
import { checkRepo, CODEX_POLICY_FILE, loadSkills, MANUAL_SKILLS } from '../cli/lib/skills.mjs'
import { REPO, sandbox } from './helpers.mjs'

const skills = loadSkills(REPO)

describe('manual-only skills', () => {
  it('the side-effect skills are manual and nothing else is', () => {
    assert.deepEqual(MANUAL_SKILLS, ['commit', 'merge', 'newsletter', 'release', 'run-step', 'tracker-write'])
    assert.deepEqual(
      skills.filter((s) => s.invocation === 'manual').map((s) => s.name),
      MANUAL_SKILLS
    )
  })

  it('each one ships the Codex policy file and keeps a portable SKILL.md', () => {
    for (const name of MANUAL_SKILLS) {
      const policy = readFileSync(path.join(REPO, 'skills', name, CODEX_POLICY_FILE), 'utf8')
      assert.match(policy, /\npolicy:\n {2}allow_implicit_invocation: false\n$/)
      const text = readFileSync(path.join(REPO, 'skills', name, 'SKILL.md'), 'utf8')
      assert.ok(!text.includes('disable-model-invocation'), `${name} source stays portable`)
    }
  })

  it('manifest --check fails when a listed skill loses the mark or its policy file', () => {
    const box = sandbox()
    try {
      const repo = path.join(box.dir, 'repo')
      for (const rel of [
        'skills',
        'shared',
        'schema',
        'templates',
        path.join('cli', 'lang'),
        'package.json',
        'skills.json'
      ])
        cpSync(path.join(REPO, rel), path.join(repo, rel), { recursive: true })
      const file = path.join(repo, 'skills', 'commit', 'SKILL.md')
      writeFileSync(file, readFileSync(file, 'utf8').replace('  invocation: manual\n', ''))
      const errors = checkRepo(repo).errors
      assert.ok(
        errors.some((e) => /skills\/commit: commits, pushes, posts or merges/.test(e)),
        errors.join('\n')
      )
      assert.ok(errors.some((e) => /skills\/commit\/agents\/openai\.yaml: the skill is not manual/.test(e)))
    } finally {
      box.cleanup()
    }
  })

  it('adds the fields before the closing fence, once, keeping CRLF', () => {
    const text = '---\nname: x\nmetadata:\n  a: b\n---\n# X\n'
    const once = withManualFields(text)
    assert.equal(once, '---\nname: x\nmetadata:\n  a: b\ndisable-model-invocation: true\ntriggers: [user]\n---\n# X\n')
    assert.equal(withManualFields(once), once)
    assert.match(withManualFields(text.replaceAll('\n', '\r\n')), /\r\ntriggers: \[user\]\r\n---\r\n/)
    assert.equal(withManualFields('# no front matter\n'), '# no front matter\n')
  })

  it('installed copies carry the fields, at user scope too, and stay up to date on sync', () => {
    const box = sandbox()
    try {
      const r = install({
        targets: ['claude', 'codex', 'devin'],
        scope: 'user',
        skills: ['commit', 'task'],
        env: box.env
      })
      assert.equal(r.skipped, 0, r.lines.join('\n'))
      for (const dir of ['.claude/skills/commit', '.agents/skills/commit']) {
        const full = path.join(box.home, dir)
        assert.ok(!lstatSync(full).isSymbolicLink(), `${dir} is a copy`)
        const text = readFileSync(path.join(full, 'SKILL.md'), 'utf8')
        assert.match(text, /\ndisable-model-invocation: true\ntriggers: \[user\]\n---\n/)
        assert.ok(existsSync(path.join(full, CODEX_POLICY_FILE)))
      }
      assert.ok(lstatSync(path.join(box.home, '.claude/skills/task')).isSymbolicLink(), 'other skills stay linked')
      assert.match(r.lines.join('\n'), /manual only/)
      assert.ok(
        sync({ env: box.env }).every((x) => x.changed === 0),
        'a second run changes nothing'
      )
    } finally {
      box.cleanup()
    }
  })
})
