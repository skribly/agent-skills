/*
 * This file tests installation adapters for project and user skill targets.
 * It verifies copied files, symlinks, records, and CLI install behavior.
 */

import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { AGENT_IDS, TARGETS } from '../cli/lib/adapters.mjs'
import { install, readRecord, resolveTargetList, sync, uninstall } from '../cli/lib/installer.mjs'
import { cli, sandbox } from './helpers.mjs'

const SKILLS = ['task', 'commit']

const EXPECTED = {
  skills: {
    project: {
      claude: ['.claude/skills/task/SKILL.md', '.claude/skills/task/scripts/tasks.mjs'],
      codex: ['.agents/skills/task/SKILL.md'],
      cursor: ['.agents/skills/task/SKILL.md'],
      antigravity: ['.agents/skills/task/SKILL.md'],
      gemini: ['.agents/skills/task/SKILL.md', '.gemini/commands/task.toml'],
      opencode: ['.agents/skills/task/SKILL.md', '.opencode/commands/task.md'],
      copilot: ['.agents/skills/task/SKILL.md'],
      devin: ['.agents/skills/task/SKILL.md'],
      kiro: ['.kiro/skills/task/SKILL.md'],
      junie: ['.agents/skills/task/SKILL.md'],
      augment: ['.agents/skills/task/SKILL.md'],
      cline: ['.cline/skills/task/SKILL.md'],
      continue: ['.continue/skills/task/SKILL.md'],
      trae: ['.trae/skills/task/SKILL.md'],
      zed: ['.agents/skills/task/SKILL.md']
    },
    user: {
      claude: ['.claude/skills/task'],
      codex: ['.agents/skills/task'],
      cursor: ['.agents/skills/task'],
      antigravity: ['.gemini/antigravity-cli/skills/task'],
      gemini: ['.agents/skills/task', '.gemini/commands/task.toml'],
      opencode: ['.agents/skills/task', '.config/opencode/commands/task.md'],
      copilot: ['.agents/skills/task'],
      devin: ['.agents/skills/task'],
      kiro: ['.kiro/skills/task'],
      junie: ['.agents/skills/task'],
      augment: ['.agents/skills/task'],
      cline: ['.cline/skills/task'],
      continue: ['.continue/skills/task'],
      trae: ['.trae/skills/task'],
      zed: ['.agents/skills/task']
    }
  },
  rules: {
    project: {
      claude: ['.claude/skills/task/SKILL.md'],
      codex: ['.agents/skills/task/SKILL.md'],
      cursor: ['.cursor/rules/task.mdc', '.cursor/agent-skills/task/reference/setup.md'],
      antigravity: ['.agents/skills/task/SKILL.md'],
      gemini: ['.gemini/commands/task.toml', '.gemini/agent-skills/task/scripts/tasks.mjs'],
      opencode: ['.opencode/commands/task.md', '.opencode/agent-skills/task/SKILL.md'],
      copilot: ['.github/instructions/task.instructions.md', '.github/agent-skills/task/SKILL.md'],
      devin: ['.agents/skills/task/SKILL.md'],
      kiro: ['.kiro/skills/task/SKILL.md'],
      junie: ['.agents/skills/task/SKILL.md'],
      augment: ['.agents/skills/task/SKILL.md'],
      cline: ['.cline/skills/task/SKILL.md'],
      continue: ['.continue/skills/task/SKILL.md'],
      trae: ['.trae/skills/task/SKILL.md'],
      zed: ['.agents/skills/task/SKILL.md']
    }
  }
}

const listTree = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : [])

describe('adapters: project scope, copy', () => {
  for (const format of ['skills', 'rules']) {
    for (const target of TARGETS) {
      it(`${target} (${format}) installs into a temp project and uninstall removes everything`, () => {
        const box = sandbox()
        try {
          const result = install({
            targets: [target],
            scope: 'project',
            project: box.project,
            skills: SKILLS,
            format,
            env: box.env
          })
          assert.equal(result.skipped, 0, result.lines.join('\n'))
          for (const rel of EXPECTED[format].project[target])
            assert.ok(existsSync(path.join(box.project, rel)), `${rel} missing`)
          assert.ok(!lstatSync(path.join(box.project, EXPECTED[format].project[target][0])).isSymbolicLink())
          assert.ok(readRecord(box.env).entries.length > 0)
          assert.deepEqual(
            listTree(box.home).filter((p) => !p.startsWith('.config')),
            [],
            'nothing written to HOME'
          )

          const again = install({
            targets: [target],
            scope: 'project',
            project: box.project,
            skills: SKILLS,
            format,
            env: box.env
          })
          assert.equal(again.changed, 0, 'second install is a no-op')

          const removed = uninstall({ targets: [target], scope: 'project', project: box.project, env: box.env })
          assert.ok(removed.removed > 0)
          assert.deepEqual(listTree(box.project), [], 'project is clean again')
          assert.equal(readRecord(box.env).entries.length, 0)
        } finally {
          box.cleanup()
        }
      })
    }
  }

  it('cursor rule has Cursor front matter and links into its support copy', () => {
    const box = sandbox()
    try {
      install({
        targets: ['cursor'],
        scope: 'project',
        project: box.project,
        skills: ['task'],
        format: 'rules',
        env: box.env
      })
      const rule = readFileSync(path.join(box.project, '.cursor/rules/task.mdc'), 'utf8')
      assert.match(rule, /^---\ndescription: ".+"\nglobs:\nalwaysApply: false\n---\n/)
      assert.match(rule, /\(\.cursor\/agent-skills\/task\/reference\/setup\.md\)/)
      assert.match(rule, /node \.cursor\/agent-skills\/task\/scripts\/tasks\.mjs/)
      const windsurf = install({
        targets: ['windsurf'],
        scope: 'project',
        project: box.project,
        skills: ['task'],
        format: 'rules',
        env: box.env
      })
      assert.equal(windsurf.skipped, 0)
      assert.match(
        readFileSync(path.join(box.project, '.windsurf/rules/task.md'), 'utf8'),
        /^---\ntrigger: model_decision\ndescription: ".+"\n---/
      )
    } finally {
      box.cleanup()
    }
  })

  it('gemini command is valid-looking TOML with {{args}}', () => {
    const box = sandbox()
    try {
      install({ targets: ['gemini'], scope: 'project', project: box.project, skills: ['task'], env: box.env })
      const toml = readFileSync(path.join(box.project, '.gemini/commands/task.toml'), 'utf8')
      assert.match(toml, /^# Generated by agent-skills/m)
      assert.match(toml, /^description = ".+"$/m)
      assert.match(toml, /^prompt = """\n[\s\S]+\{\{args\}\}\n"""\n$/m)
    } finally {
      box.cleanup()
    }
  })

  it('dry run writes nothing', () => {
    const box = sandbox()
    try {
      const result = install({ targets: TARGETS, scope: 'project', project: box.project, dryRun: true, env: box.env })
      assert.ok(result.changed > 20)
      assert.deepEqual(listTree(box.project), [])
      assert.equal(existsSync(path.join(box.home, '.config')), false)
    } finally {
      box.cleanup()
    }
  })

  it('never overwrites files it did not install (unless --force, with a backup)', () => {
    const box = sandbox()
    try {
      const mine = path.join(box.project, '.claude/skills/task')
      mkdirSync(mine, { recursive: true })
      writeFileSync(path.join(mine, 'SKILL.md'), 'my own skill\n')
      const result = install({
        targets: ['claude'],
        scope: 'project',
        project: box.project,
        skills: ['task'],
        env: box.env
      })
      assert.equal(result.skipped, 1)
      assert.equal(readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), 'my own skill\n')
      const forced = install({
        targets: ['claude'],
        scope: 'project',
        project: box.project,
        skills: ['task'],
        force: true,
        env: box.env
      })
      assert.equal(forced.changed, 1)
      assert.equal(readFileSync(path.join(`${mine}.bak-agent-skills`, 'SKILL.md'), 'utf8'), 'my own skill\n')
    } finally {
      box.cleanup()
    }
  })

  it('keeps a hand-edited copy on uninstall', () => {
    const box = sandbox()
    try {
      install({ targets: ['claude'], scope: 'project', project: box.project, skills: ['commit'], env: box.env })
      const file = path.join(box.project, '.claude/skills/commit/SKILL.md')
      writeFileSync(file, `${readFileSync(file, 'utf8')}\nlocal tweak\n`)
      const result = uninstall({ targets: ['claude'], scope: 'project', project: box.project, env: box.env })
      assert.equal(result.removed, 0)
      assert.ok(existsSync(file))
    } finally {
      box.cleanup()
    }
  })
})

describe('adapters: user scope, symlinks into a fake HOME', () => {
  let box
  before(() => {
    box = sandbox()
  })
  after(() => box.cleanup())

  it('links native skill folders and shares .agents/skills between agents', () => {
    const result = install({ targets: TARGETS, scope: 'user', skills: SKILLS, env: box.env })
    assert.equal(result.skipped, 0, result.lines.join('\n'))
    for (const [target, paths] of Object.entries(EXPECTED.skills.user)) {
      for (const rel of paths) assert.ok(existsSync(path.join(box.home, rel)), `${target}: ${rel}`)
    }
    assert.ok(lstatSync(path.join(box.home, '.claude/skills/task')).isSymbolicLink())
    assert.ok(lstatSync(path.join(box.home, '.agents/skills/task')).isSymbolicLink())
    const shared = readRecord(box.env).entries.find((e) => e.path.endsWith(path.join('.agents', 'skills', 'task')))
    assert.deepEqual(shared.targets, ['codex', 'copilot', 'gemini', 'junie', 'zed'])
    const kiro = readRecord(box.env).entries.find((e) => e.path.endsWith(path.join('.kiro', 'skills', 'task')))
    assert.deepEqual(kiro.targets, ['devin', 'kiro'], 'Devin reads ~/.kiro/skills too')
    const claude = readRecord(box.env).entries.find((e) => e.path.endsWith(path.join('.claude', 'skills', 'task')))
    assert.deepEqual(
      claude.targets,
      ['augment', 'claude', 'cursor', 'opencode'],
      'Augment, Cursor and OpenCode read ~/.claude/skills'
    )
    assert.equal(existsSync(path.join(box.home, '.codeium')), false, 'no Windsurf workflows by default')
  })

  it('sync is idempotent', () => {
    const results = sync({ env: box.env })
    assert.ok(results.every((r) => r.changed === 0))
  })

  it('partial uninstall keeps shared folders for the remaining agents', () => {
    uninstall({ targets: ['codex'], scope: 'user', env: box.env })
    assert.ok(existsSync(path.join(box.home, '.agents/skills/task')))
    uninstall({ targets: TARGETS, scope: 'user', env: box.env })
    assert.deepEqual(
      listTree(box.home).filter((p) => !p.startsWith('.config')),
      []
    )
  })

  it('cursor and windsurf rules are refused at user scope with a reason', () => {
    const result = install({
      targets: ['cursor', 'windsurf'],
      scope: 'user',
      skills: ['task'],
      format: 'rules',
      env: box.env
    })
    assert.equal(result.changed, 0)
    assert.equal(result.warnings.length, 2)
  })
})

describe('windsurf is an alias of devin', () => {
  const tree = (dir) => listTree(dir).filter((p) => !p.startsWith('.config'))

  it('resolves windsurf to devin with a notice, and keeps it only with legacyWindsurf', () => {
    const plain = resolveTargetList('windsurf,codex')
    assert.deepEqual(plain.targets, ['devin', 'codex'])
    assert.equal(plain.notices.length, 1)
    assert.match(plain.notices[0], /alias of devin/)
    assert.deepEqual(resolveTargetList('all').targets, TARGETS)
    assert.ok(!TARGETS.includes('windsurf'))
    assert.deepEqual(resolveTargetList('windsurf', { legacyWindsurf: true }).targets, ['windsurf'])
    assert.deepEqual(resolveTargetList('windsurf', { uninstall: true }).targets, ['devin', 'windsurf'])
    assert.ok(resolveTargetList('all', { uninstall: true }).targets.includes('windsurf'))
    assert.deepEqual(resolveTargetList('devin', { uninstall: true }).targets, ['devin'])
  })

  for (const scope of ['project', 'user']) {
    it(`--target windsurf installs exactly what --target devin installs (${scope} scope), no .windsurf/workflows`, () => {
      const a = sandbox()
      const b = sandbox()
      try {
        const args = (box) => (scope === 'project' ? ['--project', box.project] : [])
        const viaAlias = cli(['install', '--target', 'windsurf', '--skills', 'task,commit', ...args(a)], { env: a.env })
        assert.equal(viaAlias.code, 0, viaAlias.out)
        assert.equal(viaAlias.stdout.split('\n').filter((l) => /alias of devin/.test(l)).length, 1, 'one notice')
        const direct = cli(['install', '--target', 'devin', '--skills', 'task,commit', ...args(b)], { env: b.env })
        assert.equal(direct.code, 0, direct.out)
        const root = (box) => (scope === 'project' ? box.project : box.home)
        assert.deepEqual(tree(root(a)), tree(root(b)))
        assert.ok(tree(root(a)).includes(path.join('.agents', 'skills', 'task')))
        assert.ok(!tree(root(a)).some((p) => p.startsWith('.windsurf') || p.startsWith('.codeium')))
        assert.deepEqual(
          readRecord(a.env).entries.map((e) => e.targets),
          readRecord(b.env).entries.map((e) => e.targets)
        )
      } finally {
        a.cleanup()
        b.cleanup()
      }
    })
  }

  it('--legacy-windsurf still writes .windsurf/workflows, and rules in the rules format', () => {
    const box = sandbox()
    try {
      const r = cli(
        ['install', '--target', 'windsurf', '--legacy-windsurf', '--project', box.project, '--skills', 'task'],
        {
          env: box.env
        }
      )
      assert.equal(r.code, 0, r.out)
      assert.doesNotMatch(r.stdout, /alias of devin/)
      assert.ok(existsSync(path.join(box.project, '.windsurf/workflows/task.md')))
      assert.ok(existsSync(path.join(box.project, '.agents/skills/task/SKILL.md')))
      const rules = install({
        targets: ['windsurf'],
        scope: 'project',
        project: box.project,
        skills: ['task'],
        format: 'rules',
        env: box.env
      })
      assert.equal(rules.skipped, 0)
      assert.ok(existsSync(path.join(box.project, '.windsurf/rules/task.md')))
      assert.ok(existsSync(path.join(box.project, '.windsurf/agent-skills/task/SKILL.md')))
    } finally {
      box.cleanup()
    }
  })

  for (const target of ['windsurf', 'all']) {
    it(`uninstall --target ${target} removes the .windsurf files an older version wrote`, () => {
      const box = sandbox()
      try {
        for (const scope of ['project', 'user'])
          install({ targets: ['windsurf'], scope, project: box.project, skills: ['task', 'commit'], env: box.env })
        install({
          targets: ['windsurf'],
          scope: 'project',
          project: box.project,
          skills: ['task'],
          format: 'rules',
          env: box.env
        })
        assert.ok(existsSync(path.join(box.project, '.windsurf/workflows/task.md')))
        assert.ok(existsSync(path.join(box.home, '.codeium/windsurf/global_workflows/task.md')))
        const doctor = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout)
        assert.ok(doctor.notes.some((n) => /old Windsurf file/.test(n)))
        const project = cli(['uninstall', '--target', target, '--project', box.project], { env: box.env })
        assert.equal(project.code, 0, project.out)
        const user = cli(['uninstall', '--target', target], { env: box.env })
        assert.equal(user.code, 0, user.out)
        assert.deepEqual(listTree(box.project), [])
        assert.deepEqual(tree(box.home), [])
        assert.equal(readRecord(box.env).entries.length, 0)
      } finally {
        box.cleanup()
      }
    })
  }
})

describe('CLI install / doctor / list', () => {
  it('runs end to end through the CLI in a sandbox', () => {
    const box = sandbox()
    try {
      const dry = cli(['install', '--target', 'all', '--scope', 'project', '--project', box.project, '--dry-run'], {
        env: box.env
      })
      assert.equal(dry.code, 0, dry.out)
      assert.match(dry.stdout, /Dry run/)
      assert.deepEqual(listTree(box.project), [])
      const real = cli(['install', '--target', 'claude,codex', '--project', box.project, '--skills', 'task'], {
        env: box.env
      })
      assert.equal(real.code, 0, real.out)
      assert.ok(existsSync(path.join(box.project, '.claude/skills/task/SKILL.md')))
      const doctor = cli(['doctor', '--json', '--project', box.project], { env: box.env })
      const report = JSON.parse(doctor.stdout)
      assert.equal(report.installs.length, 1)
      assert.equal(report.agents.length, AGENT_IDS.length)
      const list = cli(['list', '--json'], { env: box.env })
      assert.equal(JSON.parse(list.stdout).version, 1)
      const bad = cli(['install', '--target', 'vim'], { env: box.env })
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /unknown target vim/)
    } finally {
      box.cleanup()
    }
  })
})
