/*
 * insideProject of json-file.mjs and a link that points nowhere: a settings file that is a dangling symbolic link (its
 * target does not exist yet, outside the project) is refused like a link that works, because writing through it would
 * create the target outside the project. A plain path, and one with a link that works inside the project's own
 * folders, behave as before.
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { insideProject } from '../cli/lib/json-file.mjs'

describe('insideProject and dangling links', () => {
  it('refuses a dangling link as the last part of the path and one in the middle', () => {
    const base = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-dangling-'))
    try {
      const project = path.join(base, 'project')
      mkdirSync(path.join(project, '.claude'), { recursive: true })
      symlinkSync(path.join(base, 'missing', 'settings.json'), path.join(project, '.claude', 'settings.json'))
      symlinkSync(path.join(base, 'missing-dir'), path.join(project, '.gemini'))
      assert.throws(() => insideProject(project, '.claude/settings.json'), /symbolic link/)
      assert.throws(() => insideProject(project, '.gemini/settings.json'), /symbolic link/)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('accepts a plain path in a project that is itself reached through a link', () => {
    const base = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-dangling-'))
    try {
      const project = path.join(base, 'project')
      mkdirSync(project)
      symlinkSync(project, path.join(base, 'alias'))
      assert.equal(
        insideProject(path.join(base, 'alias'), '.claude/settings.json'),
        path.join(realpathSync(project), '.claude', 'settings.json')
      )
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
