/*
 * Tests for `agent-skills agent-files`: generating the per-agent files from AGENTS.md in a fresh repository, a second
 * run, hand-written files kept, --check after a manual edit, doctor, and output paths with Windows separators.
 * Directory snapshots (every file below a folder with its content) back the before and after comparisons.
 */

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { INSTRUCTION_AGENTS, INSTRUCTION_FILES } from '../cli/lib/adapters.mjs'
import {
  agentFilesStatus,
  containmentProblem,
  hasMarker,
  MARKER_TEXT,
  pointerContent,
  readLock,
  realRoot,
  relPosix
} from '../cli/lib/agent-files.mjs'
import { cli, sandbox } from './helpers.mjs'

const LEGACY_CLAUDE = `<!-- ${MARKER_TEXT}. Do not edit; run \`agent-skills agent-files\` to update. -->\n@AGENTS.md\n`
const read = (project, rel) => readFileSync(path.join(project, ...rel.split('/')), 'utf8')
const exists = (project, rel) => existsSync(path.join(project, ...rel.split('/')))

function repo(box) {
  writeFileSync(path.join(box.project, 'AGENTS.md'), '# Demo\n\nOne source of instructions.\n')
}

function snapshot(dir) {
  const out = {}
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const full = path.join(entry.parentPath ?? entry.path, entry.name)
    out[path.relative(dir, full).split(path.sep).join('/')] = readFileSync(full, 'utf8')
  }
  return out
}

const run = (box, ...args) => cli(['agent-files', '--project', box.project, ...args], { env: box.env })
const runFull = (box, ...args) => run(box, '--skills', 'all', '--agents', 'gemini', ...args)

describe('agent-files: a fresh repository', () => {
  it('writes CLAUDE.md and the Copilot pointer, and nothing else, by default', () => {
    const box = sandbox()
    try {
      repo(box)
      const result = run(box)
      assert.equal(result.code, 0, result.out)
      assert.deepEqual(Object.keys(snapshot(box.project)).sort(), [
        '.github/copilot-instructions.md',
        'AGENTS.md',
        'CLAUDE.md'
      ])
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\n', 'exactly the one import line, no marker')
      const copilot = read(box.project, '.github/copilot-instructions.md')
      assert.ok(hasMarker(copilot))
      assert.match(copilot, /\[AGENTS\.md\]\(\.\.\/AGENTS\.md\)/)
      assert.ok(!exists(box.project, '.skribly/agent-files.json'), 'no lock when nothing needs recording')
      assert.ok(!exists(box.project, '.mcp.json'), 'no .mcp.json without a server')
      assert.ok(!exists(box.project, 'GEMINI.md') && !exists(box.project, '.cursor'))
      assert.ok(!exists(box.project, '.claude') && !exists(box.project, '.agents'), 'no project skills')
      assert.match(
        result.stdout,
        /Codex CLI, Cursor, Antigravity CLI, OpenCode, Devin, Kiro, Junie, Augment, Cline, Zed read AGENTS\.md directly/
      )
      assert.equal(run(box, '--check').code, 0)
    } finally {
      box.cleanup()
    }
  })

  it('--skills and --agents bring the skill folders and GEMINI.md back, and the lock remembers them', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(run(box, '--skills', 'task', '--agents', 'gemini').code, 0)
      assert.ok(exists(box.project, '.claude/skills/task/SKILL.md'))
      assert.ok(exists(box.project, '.agents/skills/task/scripts/tasks.mjs'))
      assert.match(read(box.project, 'GEMINI.md'), /\n@\.\/AGENTS\.md\n$/)
      const lock = JSON.parse(read(box.project, '.skribly/agent-files.json'))
      assert.equal(lock.version, 2)
      assert.deepEqual(lock.skills, ['task'])
      assert.deepEqual(lock.agents, ['gemini'])
      assert.ok(lock.files['.agents/skills/task'])
      assert.equal(run(box, '--check').code, 0, 'check uses the remembered choice')
      const bad = run(box, '--agents', 'cursor')
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /--agents takes gemini/)
      assert.equal(run(box, '--skills', 'none', '--agents', 'none').code, 1, 'the extras are reported')
      const left = run(box, '--check')
      assert.equal(left.code, 1, 'dropped choices leave extra items until --prune')
      assert.match(left.stdout, /x GEMINI\.md is extra/)
    } finally {
      box.cleanup()
    }
  })

  it('writes nothing for the agents that read AGENTS.md themselves, and nothing outside the project', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(runFull(box).code, 0)
      const native = INSTRUCTION_AGENTS.filter((id) => !INSTRUCTION_FILES[id].file)
      assert.deepEqual(native.sort(), [
        'antigravity',
        'augment',
        'cline',
        'codex',
        'cursor',
        'devin',
        'junie',
        'kiro',
        'opencode',
        'zed'
      ])
      const files = Object.keys(snapshot(box.project))
      assert.ok(
        !files.some((f) => /^(\.codex|\.opencode|\.devin|\.gemini|\.cursor)\//.test(f)),
        'no per-agent folders besides the documented ones'
      )
      assert.ok(!files.some((f) => /^AGENTS\.[^m]|override/i.test(f)))
      assert.deepEqual(readdirSync(box.home), [], 'HOME untouched')
    } finally {
      box.cleanup()
    }
  })

  it('pointer contents come from the adapter table', () => {
    for (const id of INSTRUCTION_AGENTS) {
      const spec = INSTRUCTION_FILES[id]
      assert.equal(pointerContent(id) === null, spec.file === null, id)
      assert.ok(
        spec.source.startsWith('https://') && /^\d{4}-\d{2}-\d{2}$/.test(spec.checked),
        `${id} has a checked source`
      )
    }
  })

  it('refuses to run without AGENTS.md', () => {
    const box = sandbox()
    try {
      const result = run(box)
      assert.equal(result.code, 1)
      assert.match(result.stderr, /AGENTS\.md not found/)
      assert.deepEqual(readdirSync(box.project), [])
    } finally {
      box.cleanup()
    }
  })
})

describe('agent-files: running twice', () => {
  it('changes nothing the second time', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(runFull(box).code, 0)
      const before = snapshot(box.project)
      const again = run(box)
      assert.equal(again.code, 0, again.out)
      assert.match(again.stdout, /0 change\(s\)/)
      assert.deepEqual(snapshot(box.project), before)
    } finally {
      box.cleanup()
    }
  })

  it('treats a checkout with Windows line endings as unchanged', () => {
    const box = sandbox()
    try {
      repo(box)
      runFull(box)
      for (const rel of ['CLAUDE.md', 'GEMINI.md']) {
        const file = path.join(box.project, rel)
        writeFileSync(file, readFileSync(file, 'utf8').replace(/\n/g, '\r\n'))
      }
      const skill = path.join(box.project, '.agents', 'skills', 'task', 'SKILL.md')
      writeFileSync(skill, readFileSync(skill, 'utf8').replace(/\n/g, '\r\n'))
      assert.equal(run(box, '--check').code, 0)
      assert.match(run(box).stdout, /0 change\(s\)/)
    } finally {
      box.cleanup()
    }
  })

  it('--dry-run writes nothing and --skills narrows the copy, remembered by the lock', () => {
    const box = sandbox()
    try {
      repo(box)
      const dry = run(box, '--dry-run')
      assert.equal(dry.code, 0)
      assert.match(dry.stdout, /nothing written/)
      assert.deepEqual(Object.keys(snapshot(box.project)), ['AGENTS.md'])
      assert.equal(run(box, '--skills', 'task,commit').code, 0)
      assert.deepEqual(readdirSync(path.join(box.project, '.agents', 'skills')).sort(), ['commit', 'task'])
      assert.equal(run(box, '--check').code, 0, 'check uses the remembered selection')
      assert.equal(run(box, '--skills', 'all').code, 0)
      assert.ok(readdirSync(path.join(box.project, '.agents', 'skills')).length > 30)
      const bad = run(box, '--skills', 'nope')
      assert.equal(bad.code, 1)
      assert.match(bad.stderr, /unknown skill nope/)
    } finally {
      box.cleanup()
    }
  })
})

describe('agent-files: files a person wrote', () => {
  it('keeps a hand-written pointer, reports it, and replaces it only with --force', () => {
    const box = sandbox()
    try {
      repo(box)
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '# My own notes\n')
      const result = run(box)
      assert.equal(result.code, 1, 'a kept file is reported with exit 1')
      assert.equal(read(box.project, 'CLAUDE.md'), '# My own notes\n')
      assert.match(result.stdout, /! CLAUDE\.md \(claude\) exists and was not generated by agent-skills; kept/)
      assert.ok(exists(box.project, '.github/copilot-instructions.md'), 'the other files are still written')

      const forced = run(box, '--force')
      assert.equal(forced.code, 0, forced.out)
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      assert.equal(read(box.project, 'CLAUDE.md.bak-agent-skills'), '# My own notes\n')
    } finally {
      box.cleanup()
    }
  })

  it('takes over a CLAUDE.md that already holds exactly the import line, without --force', () => {
    const box = sandbox()
    try {
      repo(box)
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      const result = run(box)
      assert.equal(result.code, 0, result.out)
      assert.match(result.stdout, /= CLAUDE\.md \(claude\) up to date/)
      assert.ok(!exists(box.project, 'CLAUDE.md.bak-agent-skills'))
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      assert.ok(!exists(box.project, '.skribly/agent-files.json'), 'CLAUDE.md alone needs no lock')
      assert.equal(run(box, '--check').code, 0)
    } finally {
      box.cleanup()
    }
  })

  it('regenerates a CLAUDE.md that an older version wrote with the marker, without --force', () => {
    const box = sandbox()
    try {
      repo(box)
      writeFileSync(path.join(box.project, 'CLAUDE.md'), LEGACY_CLAUDE)
      const check = run(box, '--check')
      assert.equal(check.code, 1)
      assert.match(check.stdout, /x CLAUDE\.md \(claude\) differs from what agent-skills generates/)
      const result = run(box)
      assert.equal(result.code, 0, result.out)
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      assert.ok(!exists(box.project, 'CLAUDE.md.bak-agent-skills'))
    } finally {
      box.cleanup()
    }
  })

  it('keeps a CLAUDE.md edited after generation, fails --check over it and replaces it only with --force', () => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(run(box).code, 0)
      writeFileSync(path.join(box.project, 'CLAUDE.md'), '@AGENTS.md\nExtra line.\n')
      const check = run(box, '--check')
      assert.equal(check.code, 1)
      assert.match(check.stdout, /x CLAUDE\.md \(claude\) differs from what agent-skills generates/)
      const kept = run(box)
      assert.equal(kept.code, 1)
      assert.match(kept.stdout, /! CLAUDE\.md \(claude\) exists and was not generated by agent-skills; kept/)
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\nExtra line.\n')
      assert.equal(run(box, '--force').code, 0)
      assert.equal(read(box.project, 'CLAUDE.md'), '@AGENTS.md\n')
      assert.equal(read(box.project, 'CLAUDE.md.bak-agent-skills'), '@AGENTS.md\nExtra line.\n')
    } finally {
      box.cleanup()
    }
  })

  it('keeps a hand-written skill folder of the same name', () => {
    const box = sandbox()
    try {
      repo(box)
      const mine = path.join(box.project, '.claude', 'skills', 'commit')
      mkdirSync(mine, { recursive: true })
      writeFileSync(path.join(mine, 'SKILL.md'), '---\nname: commit\ndescription: mine\n---\nMy commit skill.\n')
      const result = run(box, '--skills', 'all')
      assert.equal(result.code, 1)
      assert.match(result.stdout, /! \.claude\/skills\/commit \(claude\) exists and was not generated/)
      assert.match(readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), /My commit skill/)
      assert.ok(exists(box.project, '.claude/skills/task/SKILL.md'))
    } finally {
      box.cleanup()
    }
  })

  it('never touches a skill folder of the repository that is not one of ours', () => {
    const box = sandbox()
    try {
      repo(box)
      const own = path.join(box.project, '.claude', 'skills', 'deploy')
      mkdirSync(own, { recursive: true })
      writeFileSync(path.join(own, 'SKILL.md'), 'own\n')
      assert.equal(run(box, '--skills', 'all').code, 0)
      assert.equal(readFileSync(path.join(own, 'SKILL.md'), 'utf8'), 'own\n')
    } finally {
      box.cleanup()
    }
  })
})

describe('agent-files: symlinks and secrets', () => {
  it('counts CLAUDE.md as a symlink to AGENTS.md as configured', (t) => {
    const box = sandbox()
    try {
      repo(box)
      try {
        symlinkSync('AGENTS.md', path.join(box.project, 'CLAUDE.md'))
      } catch {
        t.skip('cannot create file symlinks here')
        return
      }
      const result = run(box)
      assert.equal(result.code, 0, result.out)
      assert.equal(lstatSync(path.join(box.project, 'CLAUDE.md')).isSymbolicLink(), true)
      assert.equal(run(box, '--check').code, 0)
      assert.ok(!exists(box.project, '.skribly/agent-files.json'))
    } finally {
      box.cleanup()
    }
  })

  it('accepts a generated CLAUDE.md that was later replaced by a symlink to AGENTS.md', (t) => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(run(box).code, 0)
      rmSync(path.join(box.project, 'CLAUDE.md'))
      try {
        symlinkSync('AGENTS.md', path.join(box.project, 'CLAUDE.md'))
      } catch {
        t.skip('cannot create file symlinks here')
        return
      }
      assert.equal(run(box, '--check').code, 0)
      const result = run(box)
      assert.equal(result.code, 0, result.out)
      assert.doesNotMatch(result.stdout, /refused|ignored/)
      assert.ok(!exists(box.project, '.skribly/agent-files.json'))
    } finally {
      box.cleanup()
    }
  })
})

function canLink() {
  const dir = path.join(os.tmpdir(), `agent-skills-link-${process.pid}-${Date.now()}`)
  try {
    mkdirSync(path.join(dir, 'target'), { recursive: true })
    symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const LINKS = canLink()
const link = (target, at) => symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')

function outsideFolder(
  box,
  names = ['rules/agents.mdc', 'copilot-instructions.md', 'skills/task/SKILL.md', 'keep.txt']
) {
  const dir = path.join(box.dir, 'outside')
  for (const name of names) {
    mkdirSync(path.dirname(path.join(dir, ...name.split('/'))), { recursive: true })
    writeFileSync(path.join(dir, ...name.split('/')), `outside ${name}\n`)
  }
  return dir
}

describe('agent-files: containment', () => {
  it('containmentProblem refuses absolute paths, "..", backslashes and empty paths, and accepts a normal one', () => {
    const box = sandbox()
    try {
      const real = realRoot(box.project)
      assert.equal(containmentProblem(real, '.github/copilot-instructions.md'), null)
      assert.equal(containmentProblem(real, 'CLAUDE.md'), null)
      assert.match(containmentProblem(real, '../outside'), /\.\./)
      assert.match(containmentProblem(real, 'a/../../outside'), /\.\./)
      assert.match(containmentProblem(real, path.resolve(box.dir, 'outside').split(path.sep).join('/')), /absolute/)
      assert.match(containmentProblem(real, '/etc/passwd'), /absolute/)
      assert.match(containmentProblem(real, 'C:/Windows/x'), /absolute/)
      assert.match(containmentProblem(real, 'a\\b'), /backslash/)
      assert.match(containmentProblem(real, ''), /empty/)
    } finally {
      box.cleanup()
    }
  })

  it(
    'refuses a write through a symlinked folder, keeps the outside folder unchanged and still writes the rest',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        const outside = outsideFolder(box)
        link(outside, path.join(box.project, '.github'))
        const before = snapshot(outside)
        const result = runFull(box)
        assert.equal(result.code, 1, result.out)
        assert.match(
          result.stdout,
          /# \.github\/copilot-instructions\.md \(copilot\) refused: \.github is a symbolic link/
        )
        assert.match(result.stdout, /1 refused/)
        assert.deepEqual(snapshot(outside), before)
        assert.ok(lstatSync(path.join(box.project, '.github')).isSymbolicLink())
        assert.ok(exists(box.project, 'GEMINI.md'), 'items that are safe are still written')
        assert.ok(exists(box.project, '.agents/skills/task/SKILL.md'))
      } finally {
        box.cleanup()
      }
    }
  )

  it('refuses a --force backup through a symlinked folder', { skip: !LINKS && 'cannot create links here' }, () => {
    const box = sandbox()
    try {
      repo(box)
      const outside = outsideFolder(box)
      link(outside, path.join(box.project, '.github'))
      mkdirSync(path.join(box.project, '.claude'), { recursive: true })
      link(path.join(outside, 'skills'), path.join(box.project, '.claude', 'skills'))
      const before = snapshot(outside)
      const result = runFull(box, '--force')
      assert.equal(result.code, 1, result.out)
      assert.match(result.stdout, /# \.github\/copilot-instructions\.md \(copilot\) refused/)
      assert.match(result.stdout, /# \.claude\/skills\/task \(claude\) refused/)
      assert.deepEqual(snapshot(outside), before)
      assert.ok(!existsSync(path.join(outside, 'copilot-instructions.md.bak-agent-skills')))
      assert.ok(!existsSync(path.join(outside, 'skills', 'task.bak-agent-skills')))
    } finally {
      box.cleanup()
    }
  })

  it('refuses to remove a stale folder behind a symlink', { skip: !LINKS && 'cannot create links here' }, () => {
    const box = sandbox()
    try {
      repo(box)
      assert.equal(runFull(box).code, 0)
      const outside = outsideFolder(box, ['task/SKILL.md', 'task/notes.md', 'keep.txt'])
      rmSync(path.join(box.project, '.agents', 'skills'), { recursive: true })
      link(outside, path.join(box.project, '.agents', 'skills'))
      const before = snapshot(outside)
      const result = runFull(box, '--force')
      assert.equal(result.code, 1, result.out)
      assert.match(result.stdout, /# \.agents\/skills\/task \(.+\) refused: \.agents\/skills is a symbolic link/)
      assert.deepEqual(snapshot(outside), before)
    } finally {
      box.cleanup()
    }
  })

  it(
    'refuses a skill folder that is itself a symlink, even with --force',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        const outside = outsideFolder(box, ['SKILL.md', 'keep.txt'])
        mkdirSync(path.join(box.project, '.claude', 'skills'), { recursive: true })
        link(outside, path.join(box.project, '.claude', 'skills', 'task'))
        const before = snapshot(outside)
        const result = runFull(box, '--force')
        assert.equal(result.code, 1)
        assert.match(result.stdout, /# \.claude\/skills\/task \(claude\) refused: .+ is a symbolic link/)
        assert.deepEqual(snapshot(outside), before)
      } finally {
        box.cleanup()
      }
    }
  )

  it(
    '--check and --dry-run report a refused item and touch nothing',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        const outside = outsideFolder(box)
        link(outside, path.join(box.project, '.github'))
        const beforeOutside = snapshot(outside)
        const beforeProject = snapshot(box.project)
        for (const flag of ['--check', '--dry-run']) {
          const result = runFull(box, flag)
          assert.equal(result.code, 1, `${flag}: ${result.out}`)
          assert.match(result.stdout, /# \.github\/copilot-instructions\.md \(copilot\) refused/, flag)
          assert.deepEqual(snapshot(outside), beforeOutside, flag)
          assert.deepEqual(snapshot(box.project), beforeProject, flag)
          assert.ok(lstatSync(path.join(box.project, '.github')).isSymbolicLink())
        }
      } finally {
        box.cleanup()
      }
    }
  )

  it('ignores and reports lock entries that name a path outside the project, and removes nothing because of them', () => {
    const box = sandbox()
    try {
      repo(box)
      const outside = outsideFolder(box, ['victim/SKILL.md', 'keep.txt'])
      const absolute = path.resolve(outside, 'victim').split(path.sep).join('/')
      mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
      writeFileSync(
        path.join(box.project, '.skribly', 'agent-files.json'),
        JSON.stringify({
          version: 1,
          skills: 'all',
          files: { '../outside/victim': true, [absolute]: true, 'docs/mine.md': true }
        })
      )
      const before = snapshot(outside)

      const lock = readLock(box.project)
      assert.deepEqual(
        lock.ignored.map((e) => e.rel),
        ['../outside/victim', absolute]
      )
      assert.deepEqual(Object.keys(lock.files), ['docs/mine.md'])

      const check = runFull(box, '--check')
      assert.equal(check.code, 1)
      assert.match(
        check.stdout,
        /# \.skribly\/agent-files\.json entry "\.\.\/outside\/victim" ignored: the path climbs out/
      )
      assert.match(check.stdout, /entry ".+" ignored: the path is absolute/)

      const result = runFull(box, '--force')
      assert.equal(result.code, 1, result.out)
      assert.match(result.stdout, /entry "\.\.\/outside\/victim" ignored/)
      assert.deepEqual(snapshot(outside), before)
      const saved = JSON.parse(read(box.project, '.skribly/agent-files.json'))
      assert.ok(
        !('../outside/victim' in saved.files) && !(absolute in saved.files),
        'the bad entries are not carried forward'
      )
      const again = run(box)
      assert.equal(again.code, 1, again.out)
      assert.match(again.stdout, /! docs\/mine\.md is extra/, 'a recorded item nobody plans is extra, not forgotten')
      assert.equal(run(box, '--prune').code, 0)
      assert.equal(run(box, '--check').code, 0, 'clean once the stray record was pruned')
    } finally {
      box.cleanup()
    }
  })

  it(
    'does not read or write a lock behind a symlinked .skribly folder',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        const outside = outsideFolder(box, ['agent-files.json', 'keep.txt'])
        writeFileSync(
          path.join(outside, 'agent-files.json'),
          '{"version":2,"skills":["task"],"agents":["gemini"],"files":{}}\n'
        )
        link(outside, path.join(box.project, '.skribly'))
        const before = snapshot(outside)
        const result = run(box)
        assert.equal(result.code, 1, result.out)
        assert.match(result.stdout, /# \.skribly\/agent-files\.json ignored: \.skribly is a symbolic link/)
        assert.deepEqual(snapshot(outside), before)
        assert.ok(
          !exists(box.project, '.agents') && !exists(box.project, 'GEMINI.md'),
          'the lock behind the link chose nothing'
        )
      } finally {
        box.cleanup()
      }
    }
  )

  it(
    'keeps CLAUDE.md as a symlink to AGENTS.md configured while a symlinked folder elsewhere is refused',
    { skip: !LINKS && 'cannot create links here' },
    (t) => {
      const box = sandbox()
      try {
        repo(box)
        try {
          symlinkSync('AGENTS.md', path.join(box.project, 'CLAUDE.md'))
        } catch {
          t.skip('cannot create file symlinks here')
          return
        }
        link(outsideFolder(box), path.join(box.project, '.github'))
        const result = runFull(box)
        assert.match(result.stdout, /= CLAUDE\.md \(claude\) up to date/)
        assert.match(result.stdout, /# \.github\/copilot-instructions\.md/)
        assert.equal(result.code, 1)
      } finally {
        box.cleanup()
      }
    }
  )

  it(
    'keeps working when a link stays inside the repository, and doctor names refused folders',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        assert.equal(runFull(box).code, 0)
        rmSync(path.join(box.project, '.claude', 'skills'), { recursive: true, force: true })
        link(path.join(box.project, '.agents', 'skills'), path.join(box.project, '.claude', 'skills'))
        for (const flag of [[], ['--force'], ['--check']]) {
          const result = runFull(box, ...flag)
          assert.equal(result.code, 0, result.out)
          assert.match(result.stdout, /\d+ up to date/)
          assert.doesNotMatch(result.stdout, /refused/)
        }
      } finally {
        box.cleanup()
      }
    }
  )

  it(
    'doctor reports refused skill folders and survives a missing project',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        repo(box)
        mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
        writeFileSync(
          path.join(box.project, '.skribly', 'agent-files.json'),
          '{"version":2,"skills":["task"],"files":{}}\n'
        )
        link(outsideFolder(box), path.join(box.project, '.agents'))
        const status = agentFilesStatus(box.project)
        assert.ok(
          status.agents.some((a) => a.reasons.some((r) => /skill folder\(s\) in .*refused \(unsafe path\)/.test(r)))
        )
        assert.equal(agentFilesStatus(path.join(box.dir, 'nope')).hasSource, false)
      } finally {
        box.cleanup()
      }
    }
  )
})

describe('agent-files --check', () => {
  it('fails on a repository that was never generated and passes after a run', () => {
    const box = sandbox()
    try {
      repo(box)
      const before = run(box, '--check')
      assert.equal(before.code, 1)
      assert.match(before.stdout, /x CLAUDE\.md \(claude\) missing/)
      assert.deepEqual(Object.keys(snapshot(box.project)), ['AGENTS.md'], 'check writes nothing')
      assert.equal(run(box).code, 0)
      const ok = run(box, '--check')
      assert.equal(ok.code, 0, ok.out)
      assert.match(ok.stdout, /All generated files are up to date/)
    } finally {
      box.cleanup()
    }
  })

  it('fails after a manual edit, a deleted file or an edited skill, and a run repairs all three', () => {
    const box = sandbox()
    try {
      repo(box)
      runFull(box)
      writeFileSync(path.join(box.project, 'GEMINI.md'), `${read(box.project, 'GEMINI.md')}Extra line.\n`)
      const edited = run(box, '--check')
      assert.equal(edited.code, 1)
      assert.match(edited.stdout, /x GEMINI\.md \(gemini\) differs/)

      rmSync(path.join(box.project, '.github', 'copilot-instructions.md'))
      writeFileSync(path.join(box.project, '.agents', 'skills', 'task', 'SKILL.md'), 'changed\n')
      const many = run(box, '--check')
      assert.equal(many.code, 1)
      assert.match(many.stdout, /x \.github\/copilot-instructions\.md \(copilot\) missing/)
      assert.match(many.stdout, /x \.agents\/skills\/task \(.+\) differs/)
      assert.match(many.stdout, /\.agents\/skills\/ \d+ skill\(s\): .*1 not in order/)

      const fixed = runFull(box)
      assert.equal(fixed.code, 0, fixed.out)
      assert.equal(run(box, '--check').code, 0)
      assert.ok(!read(box.project, 'GEMINI.md').includes('Extra line'))
    } finally {
      box.cleanup()
    }
  })

  it('fails when a generated pointer lost its content but kept the marker only in the first lines', () => {
    const box = sandbox()
    try {
      repo(box)
      runFull(box)
      writeFileSync(path.join(box.project, 'GEMINI.md'), `<!-- ${MARKER_TEXT}. -->\n# Something else\n`)
      assert.equal(run(box, '--check').code, 1)
      assert.equal(run(box).code, 0, 'a file with the marker is ours, so it is regenerated without --force')
      assert.match(read(box.project, 'GEMINI.md'), /@\.\/AGENTS\.md/)
    } finally {
      box.cleanup()
    }
  })
})

describe('agent-files: paths on Windows', () => {
  it('relPosix turns Windows separators into forward slashes', () => {
    assert.equal(relPosix('C:\\work\\shop', 'C:\\work\\shop\\.claude\\skills\\task', path.win32), '.claude/skills/task')
    assert.equal(relPosix('C:\\work\\shop', 'C:\\work\\shop', path.win32), '.')
    assert.equal(relPosix('/work/shop', '/work/shop/.agents/skills/task', path.posix), '.agents/skills/task')
  })

  it('prints and records only forward-slash paths', () => {
    const box = sandbox()
    try {
      repo(box)
      const result = runFull(box)
      const report = cli(['agent-files', '--project', box.project, '--skills', 'all', '--agents', 'gemini', '--json'], {
        env: box.env
      })
      const items = JSON.parse(report.stdout).items
      assert.ok(items.length > 70)
      for (const item of items) assert.ok(!item.path.includes('\\'), item.path)
      const listed = result.stdout.split('\n').filter((line) => /^[+~=!x] /.test(line))
      for (const line of listed) assert.ok(!line.includes('\\'), line)
      const lock = JSON.parse(read(box.project, '.skribly/agent-files.json'))
      for (const key of Object.keys(lock.files)) assert.ok(!key.includes('\\'), key)
      assert.ok(items.some((i) => i.path === '.github/copilot-instructions.md'))
    } finally {
      box.cleanup()
    }
  })
})

describe('doctor: agent files', () => {
  it('reports each agent as configured or not for the repository', () => {
    const box = sandbox()
    try {
      const empty = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout)
      assert.deepEqual(
        empty.agentFiles.agents.map((a) => a.id),
        INSTRUCTION_AGENTS
      )
      assert.ok(empty.agentFiles.agents.every((a) => !a.configured && a.reasons[0] === 'AGENTS.md missing'))

      repo(box)
      run(box)
      const plain = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout).agentFiles
      const gemini = plain.agents.find((a) => a.id === 'gemini')
      assert.equal(gemini.configured, false)
      assert.match(gemini.reasons.join(), /GEMINI\.md not generated \(agent-skills agent-files --agents gemini\)/)
      const onRequest = plain.agents.filter((a) => INSTRUCTION_FILES[a.id].optIn)
      assert.deepEqual(
        onRequest.map((a) => a.id),
        ['gemini', 'amazonq', 'continue', 'aider', 'trae']
      )
      assert.ok(onRequest.every((a) => !a.configured))
      assert.ok(plain.agents.filter((a) => !INSTRUCTION_FILES[a.id].optIn).every((a) => a.configured))

      runFull(box)
      const done = cli(['doctor', '--project', box.project], { env: box.env })
      for (const label of ['Claude Code', 'Codex CLI', 'Cursor', 'Gemini CLI', 'OpenCode', 'GitHub Copilot', 'Devin']) {
        assert.match(done.stdout, new RegExp(`${label}\\s+configured`), label)
      }

      rmSync(path.join(box.project, 'GEMINI.md'))
      rmSync(path.join(box.project, '.claude', 'skills', 'task'), { recursive: true })
      const broken = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout).agentFiles
        .agents
      const by = Object.fromEntries(broken.map((a) => [a.id, a]))
      assert.equal(by.gemini.configured, false)
      assert.match(by.gemini.reasons.join(), /GEMINI\.md missing/)
      assert.equal(by.claude.configured, false)
      assert.match(by.claude.reasons.join(), /skill folder/)
      assert.equal(by.codex.configured, true)
      assert.equal(by.devin.configured, true)
    } finally {
      box.cleanup()
    }
  })
})

function legacyRepo(box) {
  repo(box)
  assert.equal(runFull(box).code, 0)
  const cursor = path.join(box.project, '.cursor', 'rules')
  mkdirSync(cursor, { recursive: true })
  writeFileSync(
    path.join(cursor, 'agents.mdc'),
    `---\nalwaysApply: true\n---\n<!-- ${MARKER_TEXT}. -->\nFollow the project instructions in @AGENTS.md.\n`
  )
  const mcp = '{\n  "mcpServers": {}\n}\n'
  writeFileSync(path.join(box.project, '.mcp.json'), mcp)
  const lockFile = path.join(box.project, '.skribly', 'agent-files.json')
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
  writeFileSync(
    lockFile,
    JSON.stringify({
      ...lock,
      version: 1,
      skills: 'all',
      agents: undefined,
      files: { ...lock.files, '.mcp.json': sha(mcp) }
    })
  )
  return { mcp, lockFile }
}

const sha = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`

describe('agent-files --prune and extra items', () => {
  it('--check and a plain run report what an older version wrote as extra and change nothing', () => {
    const box = sandbox()
    try {
      legacyRepo(box)
      const before = snapshot(box.project)
      const lockRel = '.skribly/agent-files.json'
      const without = (snap) => Object.fromEntries(Object.entries(snap).filter(([rel]) => rel !== lockRel))
      const check = run(box, '--check')
      assert.equal(check.code, 1)
      assert.match(check.stdout, /x \.mcp\.json is extra/)
      assert.match(check.stdout, /x GEMINI\.md is extra/)
      assert.match(check.stdout, /x \.cursor\/rules\/agents\.mdc is extra/)
      assert.match(check.stdout, /x \.claude\/skills\/ \d+ skill folder\(s\) extra/)
      assert.match(check.stdout, /x \.agents\/skills\/ \d+ skill folder\(s\) extra/)
      assert.deepEqual(snapshot(box.project), before)
      const plain = run(box)
      assert.equal(plain.code, 1, 'extras are reported with exit 1')
      assert.match(plain.stdout, /! \.mcp\.json is extra: .*--prune removes it/)
      assert.deepEqual(without(snapshot(box.project)), without(before), 'a plain run removes nothing')
      assert.ok(JSON.parse(read(box.project, lockRel)).files['.mcp.json'], 'the lock still records the extras')
    } finally {
      box.cleanup()
    }
  })

  it('--prune removes exactly the recorded and marked items, then the lock, and keeps the rest', () => {
    const box = sandbox()
    try {
      legacyRepo(box)
      const own = path.join(box.project, '.claude', 'skills', 'deploy')
      mkdirSync(own, { recursive: true })
      writeFileSync(path.join(own, 'SKILL.md'), 'own\n')
      writeFileSync(path.join(box.project, 'notes.md'), 'mine\n')
      const result = run(box, '--prune')
      assert.equal(result.code, 0, result.out)
      assert.match(result.stdout, /- \.mcp\.json removed/)
      assert.match(result.stdout, /- \.skribly\/agent-files\.json removed/)
      assert.deepEqual(Object.keys(snapshot(box.project)).sort(), [
        '.claude/skills/deploy/SKILL.md',
        '.github/copilot-instructions.md',
        'AGENTS.md',
        'CLAUDE.md',
        'notes.md'
      ])
      assert.ok(!exists(box.project, '.skribly'), 'the empty folder goes with the lock')
      assert.equal(run(box, '--check').code, 0)
      assert.match(run(box, '--prune').stdout, /0 change\(s\)/, 'a second prune finds nothing')
    } finally {
      box.cleanup()
    }
  })

  it('--prune --dry-run removes nothing', () => {
    const box = sandbox()
    try {
      legacyRepo(box)
      const before = snapshot(box.project)
      const result = run(box, '--prune', '--dry-run')
      assert.match(result.stdout, /- \.mcp\.json \(would be removed\)/)
      assert.deepEqual(snapshot(box.project), before)
    } finally {
      box.cleanup()
    }
  })

  it('--prune keeps a .mcp.json with servers, a hand-written GEMINI.md and a folder not recorded', () => {
    const box = sandbox()
    try {
      const { lockFile } = legacyRepo(box)
      const mcp = '{\n  "mcpServers": { "docs": { "command": "node" } }\n}\n'
      writeFileSync(path.join(box.project, '.mcp.json'), mcp)
      writeFileSync(path.join(box.project, 'GEMINI.md'), '# my own Gemini notes\n')
      const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
      delete lock.files['.claude/skills/task']
      writeFileSync(lockFile, JSON.stringify(lock))
      const result = run(box, '--prune')
      assert.equal(result.code, 1, result.out)
      assert.match(result.stdout, /! \.mcp\.json was changed after it was generated; kept/)
      assert.equal(read(box.project, '.mcp.json'), mcp)
      assert.equal(read(box.project, 'GEMINI.md'), '# my own Gemini notes\n')
      assert.ok(exists(box.project, '.claude/skills/task/SKILL.md'), 'not recorded, so not ours to remove')
      assert.ok(!exists(box.project, '.claude/skills/commit'))
    } finally {
      box.cleanup()
    }
  })

  it(
    '--prune refuses to remove through a symlinked folder or a symlinked skill folder, and outside nothing changes',
    { skip: !LINKS && 'cannot create links here' },
    () => {
      const box = sandbox()
      try {
        legacyRepo(box)
        const outside = outsideFolder(box, ['task/SKILL.md', 'task/notes.md', 'keep.txt'])
        rmSync(path.join(box.project, '.agents', 'skills'), { recursive: true })
        link(outside, path.join(box.project, '.agents', 'skills'))
        const victim = outsideFolder(box, ['commit/SKILL.md'])
        rmSync(path.join(box.project, '.claude', 'skills', 'review'), { recursive: true })
        link(path.join(victim, 'commit'), path.join(box.project, '.claude', 'skills', 'review'))
        const marked = path.join(box.dir, 'cursor-outside')
        mkdirSync(path.join(marked, 'rules'), { recursive: true })
        writeFileSync(path.join(marked, 'rules', 'agents.mdc'), `<!-- ${MARKER_TEXT}. -->\nstay\n`)
        rmSync(path.join(box.project, '.cursor'), { recursive: true })
        link(marked, path.join(box.project, '.cursor'))
        const before = snapshot(outside)
        const beforeVictim = snapshot(victim)
        const beforeMarked = snapshot(marked)
        const result = run(box, '--prune')
        assert.equal(result.code, 1, result.out)
        assert.match(result.stdout, /entry "\.agents\/skills\/task" ignored: \.agents\/skills is a symbolic link/)
        assert.match(result.stdout, /entry "\.claude\/skills\/review" ignored: .+ is a symbolic link/)
        assert.match(result.stdout, /# \.cursor\/rules\/agents\.mdc refused: \.cursor is a symbolic link/)
        assert.deepEqual(snapshot(outside), before)
        assert.deepEqual(snapshot(victim), beforeVictim)
        assert.deepEqual(snapshot(marked), beforeMarked)
        assert.ok(lstatSync(path.join(box.project, '.agents', 'skills')).isSymbolicLink())
        assert.ok(lstatSync(path.join(box.project, '.claude', 'skills', 'review')).isSymbolicLink())
        assert.ok(lstatSync(path.join(box.project, '.cursor')).isSymbolicLink())
        assert.ok(!exists(box.project, '.claude/skills/task'), 'the safe items were still pruned')
      } finally {
        box.cleanup()
      }
    }
  )

  it('--prune never follows lock entries that name a path outside the project', () => {
    const box = sandbox()
    try {
      repo(box)
      const outside = outsideFolder(box, ['victim/SKILL.md', 'keep.txt'])
      mkdirSync(path.join(box.project, '.skribly'), { recursive: true })
      writeFileSync(
        path.join(box.project, '.skribly', 'agent-files.json'),
        JSON.stringify({ version: 1, skills: 'all', files: { '../outside/victim': true } })
      )
      const before = snapshot(outside)
      const result = run(box, '--prune')
      assert.match(result.stdout, /entry "\.\.\/outside\/victim" ignored/)
      assert.deepEqual(snapshot(outside), before)
    } finally {
      box.cleanup()
    }
  })
})
