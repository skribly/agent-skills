/*
 * End-to-end of the CLI the way a person runs it: help, a project install of two skills, the lock check, doctor,
 * uninstall, and a dry-run init that writes nothing. This repository has no browser, so the end-to-end test drives
 * the CLI in a sandbox with a fake HOME.
 */

import assert from 'node:assert/strict'
import { cpSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, REPO, sandbox } from '../helpers.mjs'

const skillFile = (project, name) => path.join(project, '.claude', 'skills', name, 'SKILL.md')

describe('CLI end to end', () => {
  it('prints help', () => {
    const help = cli(['--help'])
    assert.equal(help.code, 0, help.out)
    assert.match(help.stdout, /\binstall\b/)
    assert.match(help.stdout, /\bdoctor\b/)
    assert.match(help.stdout, /\binit\b/)
  })

  it('installs two skills into a project, doctor sees them, and uninstall removes them', () => {
    const box = sandbox()
    try {
      const project = box.project
      const install = cli(
        ['install', '--target', 'claude', '--scope', 'project', '--project', project, '--skills', 'task,commit'],
        { env: box.env }
      )
      assert.equal(install.code, 0, install.out)
      assert.ok(existsSync(skillFile(project, 'task')))
      assert.ok(existsSync(skillFile(project, 'commit')))

      const lock = cli(['lock', '--check', '--project', project], { env: box.env })
      assert.equal(lock.code, 0, lock.out)

      const doctor = cli(['doctor', '--json', '--project', project], { env: box.env })
      const report = JSON.parse(doctor.stdout)
      assert.ok(report.visibility.claude.skills >= 2, doctor.out)
      assert.equal(report.problems.length, 0, doctor.out)
      assert.equal(doctor.code, 0, doctor.out)

      const removed = cli(['uninstall', '--target', 'claude', '--scope', 'project', '--project', project], {
        env: box.env
      })
      assert.equal(removed.code, 0, removed.out)
      assert.equal(existsSync(skillFile(project, 'task')), false)
      assert.equal(existsSync(skillFile(project, 'commit')), false)
    } finally {
      box.cleanup()
    }
  })

  it('init --dry-run writes nothing in a fixture project', () => {
    const box = sandbox()
    try {
      const project = path.join(box.dir, 'node-api')
      cpSync(path.join(REPO, 'test', 'fixtures', 'projects', 'node-api'), project, { recursive: true })
      const before = readdirSync(project).sort()
      const dry = cli(['init', '--project', project, '--agents', 'claude', '--dry-run'], { env: box.env })
      assert.equal(dry.code, 0, dry.out)
      assert.deepEqual(readdirSync(project).sort(), before)
      assert.equal(existsSync(path.join(project, '.skribly')), false)
      assert.equal(existsSync(path.join(project, '.claude')), false)
    } finally {
      box.cleanup()
    }
  })
})
