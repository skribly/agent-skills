/*
 * `agent-skills config attribution` in a project and symbolic links: a `.claude/settings.json` or its backup that is a
 * link is refused, so a link committed to a repository never makes the command write outside the project. A plain
 * project still gets the settings and the backup.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { cli, sandbox } from './helpers.mjs'

const outsideFile = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-outside-'))
  const file = path.join(dir, 'settings.json')
  writeFileSync(file, '{"theme":"dark"}\n')
  return file
}

describe('config attribution and links', () => {
  it('writes the project settings and a backup in a plain project', () => {
    const box = sandbox()
    try {
      mkdirSync(path.join(box.project, '.claude'))
      writeFileSync(path.join(box.project, '.claude', 'settings.json'), '{"theme":"dark"}\n')
      const r = cli(['config', 'attribution', 'off', '--project', box.project], { env: box.env })
      assert.equal(r.code, 0, r.out)
      assert.match(readFileSync(path.join(box.project, '.claude', 'settings.json'), 'utf8'), /"commit": ""/)
      assert.equal(
        readFileSync(path.join(box.project, '.claude', 'settings.json.bak-agent-skills'), 'utf8'),
        '{"theme":"dark"}\n'
      )
    } finally {
      box.cleanup()
    }
  })

  it('refuses a .claude/settings.json that links outside the project', () => {
    const box = sandbox()
    try {
      const target = outsideFile()
      mkdirSync(path.join(box.project, '.claude'))
      symlinkSync(target, path.join(box.project, '.claude', 'settings.json'))
      const r = cli(['config', 'attribution', 'off', '--project', box.project], { env: box.env })
      assert.notEqual(r.code, 0)
      assert.match(r.out, /symbolic link/)
      assert.equal(readFileSync(target, 'utf8'), '{"theme":"dark"}\n')
    } finally {
      box.cleanup()
    }
  })

  it('refuses a backup file that links outside the project', () => {
    const box = sandbox()
    try {
      const target = outsideFile()
      mkdirSync(path.join(box.project, '.claude'))
      writeFileSync(path.join(box.project, '.claude', 'settings.json'), '{"theme":"dark"}\n')
      symlinkSync(target, path.join(box.project, '.claude', 'settings.json.bak-agent-skills'))
      const r = cli(['config', 'attribution', 'off', '--project', box.project], { env: box.env })
      assert.notEqual(r.code, 0)
      assert.equal(readFileSync(target, 'utf8'), '{"theme":"dark"}\n')
      assert.equal(readFileSync(path.join(box.project, '.claude', 'settings.json'), 'utf8'), '{"theme":"dark"}\n')
      assert.ok(existsSync(target))
    } finally {
      box.cleanup()
    }
  })
})
