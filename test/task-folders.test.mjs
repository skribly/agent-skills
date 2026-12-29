/*
 * Tests of the task folders of decision D67 on the reading side: the shared task-paths.mjs finds the workflow file in
 * `.skribly/` before `.tasks/`, keeps a task in the `.tasks/<id>/` it has and sends a new one to `.skribly/tasks/`; the
 * report skill drafts and writes REPORT.md in a Skribly Agent task folder, reading criteria an issue quotes; and the
 * test-loop skill takes its base branch from `.skribly/workflow.md` as from `.tasks/workflow.md`.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { taskFolder, workflowFile } from '../shared/scripts/task-paths.mjs'
import { detectBase } from '../skills/test-loop/scripts/related.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const write = (dir, rel, text) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  writeFileSync(path.join(dir, rel), text)
}

describe('task folders of D67', () => {
  it('finds the workflow file in .skribly/ first, then in .tasks/', () => {
    const box = sandbox()
    try {
      assert.equal(workflowFile(box.project), null)
      write(box.project, '.tasks/workflow.md', '- Base branch: main\n')
      assert.equal(workflowFile(box.project), path.join(box.project, '.tasks', 'workflow.md'))
      write(box.project, '.skribly/workflow.md', '- Base branch: develop\n')
      assert.equal(workflowFile(box.project), path.join(box.project, '.skribly', 'workflow.md'))
    } finally {
      box.cleanup()
    }
  })

  it('keeps a task in its .tasks/ folder, and sends a new one to .skribly/tasks/', () => {
    const box = sandbox()
    try {
      assert.deepEqual(taskFolder(box.project, 'T1'), {
        dir: path.join(box.project, '.skribly', 'tasks', 'T1'),
        rel: '.skribly/tasks/T1',
        exists: false,
        legacy: false
      })
      mkdirSync(path.join(box.project, '.skryba', 'tasks', 'T1'), { recursive: true })
      assert.equal(taskFolder(box.project, 'T1').rel, '.skryba/tasks/T1')
      mkdirSync(path.join(box.project, '.skribly', 'tasks', 'T1'), { recursive: true })
      assert.equal(taskFolder(box.project, 'T1').rel, '.skribly/tasks/T1')
      mkdirSync(path.join(box.project, '.tasks', 'T1'), { recursive: true })
      assert.equal(taskFolder(box.project, 'T1').rel, '.tasks/T1')
    } finally {
      box.cleanup()
    }
  })

  it('names a folder by the full key and never takes the plans or specs for a task', () => {
    const box = sandbox()
    try {
      assert.equal(taskFolder(box.project, '7', 'owner/repo#7').rel, '.skribly/tasks/owner-repo-7')
      assert.equal(taskFolder(box.project, '../../x').rel, '.skribly/tasks/x')
      mkdirSync(path.join(box.project, '.tasks', 'specs'), { recursive: true })
      assert.equal(taskFolder(box.project, 'specs').rel, '.skribly/tasks/specs')
    } finally {
      box.cleanup()
    }
  })

  it('drafts a report from a Skribly Agent task folder and writes it there', () => {
    const box = sandbox()
    try {
      spawnSync('git', ['init', '-q'], { cwd: box.project, env: box.env })
      write(
        box.project,
        '.skribly/tasks/SKR-7/TASK.md',
        '# SKR-7 — Export\n\n## Opis\n\n> ## Acceptance criteria\n> - [ ] the export downloads\n'
      )
      const report = path.join(REPO, 'skills', 'report', 'scripts', 'report.mjs')
      const run = (args) => spawnSync(process.execPath, [report, ...args], { cwd: box.project, encoding: 'utf8' })
      const draft = run(['draft', 'SKR-7'])
      assert.equal(draft.status, 0, draft.stderr)
      assert.match(draft.stdout, /from \.skribly\/tasks\/SKR-7\/TASK\.md: 1 criteria/)
      assert.equal(run(['draft', 'SKR-7', '--write']).status, 0)
      assert.match(readFileSync(path.join(box.project, '.skribly/tasks/SKR-7/REPORT.md'), 'utf8'), /^# SKR-7: Export$/m)
      assert.equal(existsSync(path.join(box.project, '.tasks')), false)
    } finally {
      box.cleanup()
    }
  })

  it('takes the base branch from .skribly/workflow.md', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'a.txt', 'a\n')
      git(['add', 'a.txt'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      git(['branch', 'develop'], { cwd: box.project, env: box.env })
      write(box.project, '.skribly/workflow.md', '- Base branch: develop\n')
      assert.equal(detectBase(box.project, ''), 'develop')
    } finally {
      box.cleanup()
    }
  })
})
