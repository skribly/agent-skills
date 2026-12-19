/*
 * skills-lock.json: the content hash matches the test vectors the `skills` CLI publishes, install and init at project
 * scope write version 2 entries, entries of other tools are kept, `lock --check` and doctor report a modified or
 * missing skill, and uninstall drops only its own entries (and the file once it is empty). All in a sandbox.
 */

import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { install, uninstall } from '../cli/lib/installer.mjs'
import { folderHash, hashFiles, LOCK_FILE, lockStatus } from '../cli/lib/skills-lock.mjs'
import { cli, sandbox } from './helpers.mjs'

const readLock = (root) => JSON.parse(readFileSync(path.join(root, LOCK_FILE), 'utf8'))

describe('skills-lock.json content hash', () => {
  it('matches the published test vectors', () => {
    assert.equal(hashFiles([]), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    assert.equal(
      hashFiles([{ path: 'SKILL.md', content: '# hi\n' }]),
      '93c36952d8843b33e68ae970ebabcc03e1687c9bb0dd1ecaf357060318952f55'
    )
    assert.equal(
      hashFiles([
        { path: 'docs/b.md', content: 'b\n' },
        { path: 'SKILL.md', content: 'a\n' }
      ]),
      'b22c4d22aa319d2924312fa18fcbfedc88fa89c74dbd8f298c683e1caf7b7f24'
    )
  })

  it('reads CRLF as LF, leaves out metadata.json and .git, and keeps binary bytes', () => {
    const box = sandbox()
    try {
      const a = path.join(box.dir, 'a')
      const b = path.join(box.dir, 'b')
      for (const d of [a, b]) mkdirSync(path.join(d, '.git'), { recursive: true })
      writeFileSync(path.join(a, 'SKILL.md'), 'a\n')
      writeFileSync(path.join(b, 'SKILL.md'), 'a\r\n')
      writeFileSync(path.join(b, 'metadata.json'), '{}')
      writeFileSync(path.join(b, '.git', 'HEAD'), 'x')
      assert.equal(folderHash(a), folderHash(b))
      assert.equal(folderHash(a), hashFiles([{ path: 'SKILL.md', content: 'a\n' }]))
      writeFileSync(path.join(b, 'x.bin'), Buffer.from([0, 13, 10]))
      assert.equal(
        folderHash(b),
        hashFiles([
          { path: 'SKILL.md', content: 'a\n' },
          { path: 'x.bin', content: Buffer.from([0, 13, 10]) }
        ])
      )
    } finally {
      box.cleanup()
    }
  })
})

describe('skills-lock.json from install, doctor and lock --check', () => {
  it('install --scope project writes version 2 entries in the skills CLI shape', () => {
    const box = sandbox()
    try {
      writeFileSync(
        path.join(box.project, LOCK_FILE),
        `${JSON.stringify({ version: 2, skills: { other: { source: 'a/b', sourceType: 'github', computedHash: 'x' } } })}\n`
      )
      install({
        targets: ['claude', 'codex'],
        scope: 'project',
        project: box.project,
        skills: ['task', 'commit'],
        env: box.env
      })
      const lock = readLock(box.project)
      assert.equal(lock.version, 2)
      assert.deepEqual(Object.keys(lock.skills), ['commit', 'other', 'task'])
      assert.deepEqual(lock.skills.task, {
        source: 'skribly/agent-skills',
        sourceType: 'github',
        skillPath: 'skills/task/SKILL.md',
        computedHash: folderHash(path.join(box.project, '.agents/skills/task')),
        via: 'agent-skills'
      })
      assert.equal(lock.skills.commit.computedHash, folderHash(path.join(box.project, '.claude/skills/commit')))
      assert.deepEqual(
        lockStatus(box.project)
          .entries.filter((e) => e.via)
          .map((e) => e.state),
        ['tracked', 'tracked']
      )
      const before = readFileSync(path.join(box.project, LOCK_FILE), 'utf8')
      install({
        targets: ['claude', 'codex'],
        scope: 'project',
        project: box.project,
        skills: ['task', 'commit'],
        env: box.env
      })
      assert.equal(readFileSync(path.join(box.project, LOCK_FILE), 'utf8'), before, 'a second run writes nothing new')

      uninstall({ targets: ['claude', 'codex'], scope: 'project', project: box.project, env: box.env })
      assert.deepEqual(Object.keys(readLock(box.project).skills), ['other'], 'only our entries go')
    } finally {
      box.cleanup()
    }
  })

  it('lock --check and doctor report a hand edit; uninstall removes the emptied file', () => {
    const box = sandbox()
    try {
      const r = cli(['install', '--target', 'codex', '--project', box.project, '--skills', 'task', '--no-detect'], {
        env: box.env
      })
      assert.equal(r.code, 0, r.out)
      assert.match(r.stdout, /~ skills-lock\.json \(1 skill\(s\), content hashes\)/)
      assert.equal(cli(['lock', '--check', '--project', box.project], { env: box.env }).code, 0)
      writeFileSync(path.join(box.project, '.agents/skills/task/SKILL.md'), 'changed\n')
      const check = cli(['lock', '--check', '--project', box.project], { env: box.env })
      assert.equal(check.code, 1)
      assert.match(check.stdout, /x task modified \(\.agents\/skills\/task\)/)
      const doctor = JSON.parse(cli(['doctor', '--json', '--project', box.project], { env: box.env }).stdout)
      assert.ok(doctor.issues.some((i) => /task differs from its content hash in skills-lock\.json/.test(i.problem)))
      cli(['uninstall', '--target', 'codex', '--project', box.project, '--force'], { env: box.env })
      assert.equal(existsSync(path.join(box.project, LOCK_FILE)), false)
    } finally {
      box.cleanup()
    }
  })

  it('init records the skills it installs', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"x"}\n')
      const r = cli(['init', '--project', box.project, '--agents', 'claude'], { env: box.env })
      assert.equal(r.code, 0, r.out)
      const lock = readLock(box.project)
      assert.ok(Object.keys(lock.skills).includes('task'))
      assert.equal(cli(['lock', '--check', '--project', box.project], { env: box.env }).code, 0)
    } finally {
      box.cleanup()
    }
  })

  it('a lock that is not JSON is reported, never overwritten', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.project, LOCK_FILE), '{oops')
      const r = install({ targets: ['codex'], scope: 'project', project: box.project, skills: ['task'], env: box.env })
      assert.match(r.warnings.join('\n'), /skills-lock\.json not updated: skills-lock\.json is not valid JSON/)
      assert.equal(readFileSync(path.join(box.project, LOCK_FILE), 'utf8'), '{oops')
      assert.equal(cli(['lock', '--check', '--project', box.project], { env: box.env }).code, 1)
    } finally {
      box.cleanup()
    }
  })
})

describe('skills-lock.json as a symbolic link', () => {
  it('is not written through, whether it points at a file or at nothing', () => {
    for (const dangling of [false, true]) {
      const box = sandbox()
      try {
        const outside = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-outside-'))
        const target = path.join(outside, 'lock.json')
        const before = '{"version":2,"skills":{}}\n'
        if (!dangling) writeFileSync(target, before)
        symlinkSync(target, path.join(box.dir, LOCK_FILE))
        const r = cli(['install', '--project', box.dir, '--target', 'claude', '--skills', 'project-docs'], {
          env: box.env
        })
        assert.equal(r.code, 0, r.out)
        assert.ok(lstatSync(path.join(box.dir, LOCK_FILE)).isSymbolicLink())
        if (dangling) assert.ok(!existsSync(target), 'no file created through the link')
        else assert.equal(readFileSync(target, 'utf8'), before)
        assert.match(r.out, /symbolic link/)
      } finally {
        box.cleanup()
      }
    }
  })
})
