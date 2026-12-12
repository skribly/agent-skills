/*
 * Unit and CLI tests for the v1 task file format validator (W4-A-T26, D67): verifies
 * Agent-format `.skribly/tasks/<safeKey>/` folders (a local task with an empty url included),
 * legacy `.tasks/<id>/` folders written by the skill's own renderTask passing with a warning,
 * invalid key/heading/meta rejection, a folder that is not safeKey(key), the STATE.md size
 * warning, and `agent-skills tasks validate [folder]` exit codes.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { validateTaskFolder, validateTasksRoot } from '../cli/lib/task-files.mjs'
import { renderTask } from '../skills/task/scripts/lib/store.mjs'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const CLI_PATH = join(REPO_ROOT, 'cli', 'agent-skills.mjs')
const tempDirs = []

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'agent-skills-tasks-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('v1 task file format validator (W4-A-T26)', () => {
  it('validates canonical .skribly/tasks/<safeKey>/ Agent-format folders and warns on legacy .tasks/', () => {
    const project = makeTempDir()
    const canonicalDir = join(project, '.skribly', 'tasks', 'PROJ-42')
    const githubDir = join(project, '.skribly', 'tasks', 'owner-repo-12')
    const legacyDir = join(project, '.tasks', 'legacy-1')
    mkdirSync(canonicalDir, { recursive: true })
    mkdirSync(githubDir, { recursive: true })
    mkdirSync(legacyDir, { recursive: true })

    writeFileSync(
      join(canonicalDir, 'TASK.md'),
      '# PROJ-42 — Add task format validator\n\n- Tracker: jira (https://example.atlassian.net/browse/PROJ-42)\n- Status: Open\n- Pobrano: 2026-12-11T12:00:00.000Z\n\n## Opis\n\nValidate task folders.\n'
    )
    writeFileSync(
      join(canonicalDir, 'meta.json'),
      JSON.stringify({
        key: 'PROJ-42',
        title: 'Add task format validator',
        url: 'https://example.atlassian.net/browse/PROJ-42'
      })
    )
    writeFileSync(join(canonicalDir, 'STATE.md'), '# Stan: PROJ-42 — Add task format validator\n\nEtap: analiza\n')

    writeFileSync(
      join(githubDir, 'TASK.md'),
      '# owner/repo#12 — Add dark mode\n\n- Tracker: github (https://github.com/owner/repo/issues/12)\n\n## Opis\n\nDark mode.\n'
    )
    writeFileSync(
      join(githubDir, 'meta.json'),
      JSON.stringify({ key: 'owner/repo#12', title: 'Add dark mode', url: 'https://github.com/owner/repo/issues/12' })
    )

    writeFileSync(join(legacyDir, 'TASK.md'), '# legacy-1 — Legacy task\n\n## Description\n\nLegacy task body.\n')

    const report = validateTasksRoot(project)
    assert.equal(report.ok, true)
    assert.equal(report.tasks.length, 3)
    assert.equal(report.warnings.length, 1)
    assert.match(report.warnings[0], /Legacy task folder legacy-1/)
  })

  it('accepts a legacy .tasks/ folder written by renderTask, and a local Agent task with an empty url', () => {
    const project = makeTempDir()
    const legacyDir = join(project, '.tasks', 'ENG-7')
    mkdirSync(legacyDir, { recursive: true })
    const task = {
      key: 'ENG-7',
      title: 'A title that is much longer than two hundred characters '.repeat(5).trim(),
      url: 'https://linear.app/team/issue/ENG-7',
      status: 'Todo',
      tracker: 'linear',
      updated: '2026-12-11T10:00:00Z',
      fields: [],
      relations: [],
      description: 'Body.',
      attachments: [],
      comments: []
    }
    writeFileSync(join(legacyDir, 'TASK.md'), renderTask(task, new Date('2026-12-11T12:00:00Z')))
    writeFileSync(join(legacyDir, '.fetch.json'), '{}')
    const adHocDir = join(project, '.tasks', 'ad-hoc-1')
    mkdirSync(adHocDir, { recursive: true })
    writeFileSync(join(adHocDir, 'TASK.md'), 'Just a note, no heading.\n')

    const localDir = join(project, '.skribly', 'tasks', 'W-12111530')
    mkdirSync(localDir, { recursive: true })
    writeFileSync(join(localDir, 'TASK.md'), '# W-12111530 — Local task\n\n- Tracker: local\n\n## Opis\n\nBody.\n')
    writeFileSync(
      join(localDir, 'meta.json'),
      JSON.stringify({ key: 'W-12111530', title: 'Local task', url: '', trackerId: 'local' })
    )

    const report = validateTasksRoot(project)
    assert.equal(report.ok, true, JSON.stringify(report.tasks.map((t) => t.errors)))
    assert.equal(report.tasks.length, 3)
    assert.equal(report.warnings.filter((w) => w.includes('.tasks/')).length, 2)
  })

  it('refuses a folder that is not safeKey of the heading key and a meta.json key that differs', () => {
    const project = makeTempDir()
    const dir = join(project, '.skribly', 'tasks', 'ENG-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'TASK.md'), '# ENG-2 — Wrong folder\n\n## Opis\n\nBody.\n')
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ key: 'ENG-3', title: 'Wrong folder' }))
    const result = validateTaskFolder(dir)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some((e) => e.includes('does not match safeKey')))
    assert.ok(result.errors.some((e) => e.includes('differs from the TASK.md heading key')))
  })

  it('rejects missing heading, missing Opis section and invalid meta.json, and only warns about a large STATE.md', () => {
    const project = makeTempDir()
    const badDir = join(project, '.skribly', 'tasks', 'BAD-1')
    mkdirSync(badDir, { recursive: true })
    writeFileSync(join(badDir, 'TASK.md'), 'No heading here\n')
    writeFileSync(join(badDir, 'meta.json'), '{not-json')
    writeFileSync(join(badDir, 'STATE.md'), 'x'.repeat(70_000))

    const result = validateTaskFolder(badDir)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some((e) => e.includes('# <KEY> — <title>')))
    assert.ok(result.errors.some((e) => e.includes('## Opis')))
    assert.ok(result.errors.some((e) => e.includes('meta.json is not valid JSON')))
    assert.ok(!result.errors.some((e) => e.includes('STATE.md')))
    assert.ok(result.warnings.some((w) => w.includes('STATE.md of BAD-1 is over the advised')))
  })

  it('wires agent-skills tasks validate [folder] with exit code 0 on valid and 1 on invalid folders', () => {
    const project = makeTempDir()
    const goodDir = join(project, '.skribly', 'tasks', 'ENG-10')
    mkdirSync(goodDir, { recursive: true })
    writeFileSync(join(goodDir, 'TASK.md'), '# ENG-10 — Ship CLI validate\n\n## Opis\n\nReady.\n')

    const okRes = spawnSync(process.execPath, [CLI_PATH, 'tasks', 'validate', project, '--lang', 'en'], {
      encoding: 'utf8'
    })
    assert.equal(okRes.status, 0)
    assert.match(okRes.stdout, /OK: ENG-10/)

    const badDir = join(project, '.skribly', 'tasks', 'ENG-11')
    mkdirSync(badDir, { recursive: true })
    writeFileSync(join(badDir, 'TASK.md'), 'Broken task file\n')

    const failRes = spawnSync(process.execPath, [CLI_PATH, 'tasks', 'validate', badDir, '--lang', 'pl'], {
      encoding: 'utf8'
    })
    assert.equal(failRes.status, 1)
    assert.match(failRes.stderr, /BŁĄD \(ENG-11\):/)
  })
})
