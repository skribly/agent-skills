/*
 * Unit tests of the small CLI helpers that had no test of their own. cli/lib/json-file.mjs: a path outside the
 * project or through a symbolic link is refused, a missing or empty file reads as {}, a byte order mark is skipped, a
 * broken file or a non-object fails with a message, the first write keeps a .bak-agent-skills copy and objectAt makes
 * a missing section. cli/lib/paths.mjs: AGENT_SKILLS_HOME, CLAUDE_CONFIG_DIR and XDG_CONFIG_HOME are honoured, a packaged copy is told
 * apart and display shortens paths inside the project and home. cli/lib/fit.mjs: a skill without stacks fits every
 * project, the settings file reads safely and is written sorted, without duplicates and only when it changes.
 */

import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { fits, readSettings, SETTINGS_PATH, writeSettings } from '../cli/lib/fit.mjs'
import { insideProject, objectAt, readJsonObject, writeJsonObject } from '../cli/lib/json-file.mjs'
import { claudeHome, display, packaged, xdgConfig } from '../cli/lib/paths.mjs'

const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'agent-skills-lib-')))
after(() => rmSync(root, { recursive: true, force: true }))
const project = (name) => {
  const dir = path.join(root, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

describe('json-file', () => {
  it('refuses paths outside the project and through a symbolic link', () => {
    const dir = project('inside')
    assert.equal(insideProject(dir, '.claude/settings.json'), path.join(path.resolve(dir), '.claude', 'settings.json'))
    assert.throws(() => insideProject(dir, '../elsewhere.json'), /outside the project/)
    assert.throws(() => insideProject(dir, '.'), /outside the project/)
    symlinkSync(project('target'), path.join(dir, 'linked'))
    assert.throws(() => insideProject(dir, 'linked/file.json'), /symbolic link; refused/)
  })

  it('reads missing, empty and BOM files and refuses broken ones', () => {
    const dir = project('read')
    const file = path.join(dir, 'a.json')
    assert.deepEqual(readJsonObject(file), {})
    writeFileSync(file, '  \n')
    assert.deepEqual(readJsonObject(file), {})
    writeFileSync(file, '\uFEFF{"a":1}')
    assert.deepEqual(readJsonObject(file), { a: 1 })
    writeFileSync(file, '{broken')
    assert.throws(() => readJsonObject(file), /is not valid JSON .*nothing was changed/)
    writeFileSync(file, '[1]')
    assert.throws(() => readJsonObject(file), /not an object/)
  })

  it('keeps one backup of the first version and makes missing sections', () => {
    const dir = project('write')
    const file = path.join(dir, 'deep', 'b.json')
    writeJsonObject(file, { v: 1 })
    assert.equal(existsSync(`${file}.bak-agent-skills`), false)
    writeJsonObject(file, { v: 2 })
    writeJsonObject(file, { v: 3 })
    assert.deepEqual(JSON.parse(readFileSync(`${file}.bak-agent-skills`, 'utf8')), { v: 1 })
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { v: 3 })
    const data = { hooks: [1] }
    objectAt(data, 'hooks').x = 1
    objectAt(data, 'env').Y = '2'
    assert.deepEqual(data, { hooks: { x: 1 }, env: { Y: '2' } })
  })
})

describe('paths', () => {
  it('honours the agent config variables', () => {
    const home = path.join(root, 'home')
    assert.equal(claudeHome({ AGENT_SKILLS_HOME: home }), path.join(home, '.claude'))
    assert.equal(claudeHome({ AGENT_SKILLS_HOME: home, CLAUDE_CONFIG_DIR: 'rel/claude' }), path.resolve('rel/claude'))
    assert.equal(xdgConfig({ AGENT_SKILLS_HOME: home }), path.join(home, '.config'))
    assert.equal(xdgConfig({ AGENT_SKILLS_HOME: home, XDG_CONFIG_HOME: '/x' }), '/x')
  })

  it('tells a packaged copy apart and shortens displayed paths', () => {
    assert.equal(packaged(path.join(root, 'node_modules', '@skribly', 'agent-skills')), true)
    assert.equal(packaged(path.join(root, 'agent-skills')), false)
    const home = path.join(root, 'home')
    const repo = path.join(home, 'code', 'app')
    assert.equal(display(path.join(repo, 'a', 'b.md'), { root: repo, home }), 'a/b.md')
    assert.equal(display(repo, { root: repo, home }), '.')
    assert.equal(display(path.join(home, '.claude'), { root: repo, home }), '~/.claude')
    assert.equal(display(`${repo}-other`, { root: repo }), `${repo}-other`.split(path.sep).join('/'))
  })
})

describe('fit settings', () => {
  it('fits general skills everywhere and stack skills only on a match', () => {
    assert.equal(fits({ name: 'docs' }, []), true)
    assert.equal(fits({ name: 'php', stacks: ['php'] }, ['node']), false)
    assert.equal(fits({ name: 'php', stacks: ['php', 'web'] }, ['web']), true)
  })

  it('reads safely and writes sorted, unique and only on change', () => {
    const dir = project('settings')
    assert.deepEqual(readSettings(dir), { version: 1, enabled: [], disabled: [] })
    const first = writeSettings(dir, { enabled: ['b', 'a', 'b'], disabled: [] })
    assert.equal(first.changed, true)
    assert.deepEqual(readSettings(dir), { version: 1, enabled: ['a', 'b'], disabled: [] })
    assert.equal(writeSettings(dir, { enabled: ['a', 'b'], disabled: [] }).changed, false)
    assert.equal(writeSettings(dir, { enabled: ['c'], disabled: [] }, { dryRun: true }).changed, true)
    assert.deepEqual(readSettings(dir).enabled, ['a', 'b'])
    writeFileSync(path.join(dir, SETTINGS_PATH), '{"enabled":[1,"x"],"disabled":"no"}')
    assert.deepEqual(readSettings(dir), { version: 1, enabled: ['x'], disabled: [] })
    writeFileSync(path.join(dir, SETTINGS_PATH), '{')
    assert.throws(() => readSettings(dir), /not valid JSON/)
  })

  it('refuses to write the settings through a symbolic link', () => {
    const dir = project('linked-settings')
    symlinkSync(project('outside'), path.join(dir, '.skribly'))
    assert.throws(() => writeSettings(dir, { enabled: ['a'], disabled: [] }), /outside the project/)
  })
})
