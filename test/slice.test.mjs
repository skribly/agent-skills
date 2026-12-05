/*
 * Tests of the slice skill script on a small app in the template's shape: the rename keeps word boundaries,
 * conventions reads and checks the reference, module derives a module and wires the composition root and the schema
 * list, new derives a slice and wires the module index and its tool list, and check finds a handler that does not
 * authorise first, a transaction for another organisation, an import of another slice and a query that writes.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { forms, renamer } from '../skills/slice/scripts/app-reference.mjs'
import { addToArrays } from '../skills/slice/scripts/slice.mjs'
import { FILES, writeApp } from './app-fixture.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'slice', 'scripts', 'slice.mjs')
const run = (box, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--project', box.project], { encoding: 'utf8', env: box.env })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const file = (box, rel) => readFileSync(path.join(box.project, rel), 'utf8')
const withApp = (fn, overrides) => {
  const box = sandbox()
  try {
    writeApp(box.project, overrides)
    fn(box)
  } finally {
    box.cleanup()
  }
}

describe('slice: rename', () => {
  it('renames every case form of a name and nothing inside another word', () => {
    assert.deepEqual(forms('create-note'), {
      kebab: 'create-note',
      camel: 'createNote',
      pascal: 'CreateNote',
      snake: 'create_note',
      upper: 'CREATE_NOTE'
    })
    const rename = renamer([
      ['notes', 'tasks'],
      ['note', 'task']
    ])
    assert.equal(
      rename("notesTable toNote NOTE_TITLE_MAX NOTES_WRITE 'notes.create-note' clearNotes NotePageSchema"),
      "tasksTable toTask TASK_TITLE_MAX TASKS_WRITE 'tasks.create-task' clearTasks TaskPageSchema"
    )
    assert.equal(rename('denote a Notebook of notebooks, Notatka'), 'denote a Notebook of notebooks, Notatka')
    assert.equal(
      renamer([['create-note', 'complete-task']])('createNote createNoteRoute create-note note'),
      'completeTask completeTaskRoute complete-task note'
    )
  })

  it('adds a name to a one-line array and keeps a sorted array sorted', () => {
    const swap = renamer([['notes', 'tasks']])
    assert.equal(addToArrays('const m = [notes]', ['notes'], swap).text, 'const m = [notes, tasks]')
    assert.equal(addToArrays("x([ 'b', 'notes' ])", ["'notes'"], swap).text, "x(['b', 'notes', 'tasks'])")
    assert.equal(addToArrays('[zeta, notes]', ['notes'], swap).text, '[zeta, notes, tasks]')
    assert.equal(addToArrays('[other]', ['notes'], swap).added.length, 0)
  })
})

describe('slice: conventions and check', () => {
  it('names the reference and checks its two slices', () => {
    withApp((box) => {
      const r = run(box, 'conventions')
      assert.equal(r.code, 0, r.err)
      assert.match(
        r.out,
        /reference module: src\/modules\/notes \(entity note; command slice create-note, query slice list-notes\)/
      )
      assert.match(r.out, /ok create-note: authorises first/)
      assert.match(r.out, /ok create-note: outbox \(publish\(tx, \.\.\.\) inside the transaction\)/)
      assert.match(r.out, /ok list-notes: query never writes/)
      assert.match(r.out, /boundary rules \(\.dependency-cruiser\.cjs\): slice-not-to-slice, hono-only-in-route/)
      assert.doesNotMatch(r.out, /\bfail\b/)
    })
  })

  it('passes the reference and fails the faults a boundary check cannot see', () => {
    const handler = FILES['src/modules/notes/slices/create-note/handler.ts']
    withApp((box) => {
      assert.equal(run(box, 'check').code, 0)
      const put = (rel, text) => writeFileSync(path.join(box.project, rel), text)
      put(
        'src/modules/notes/slices/create-note/handler.ts',
        handler.replace('deps.db.tx(input.orgId,', 'deps.db.tx(context.orgId,').replace('publish(tx,', 'publish(other,')
      )
      put(
        'src/modules/notes/slices/list-notes/query.ts',
        `${FILES['src/modules/notes/slices/list-notes/query.ts']}import { createNote } from '../create-note/handler.ts'\nimport { Hono } from 'hono'\nexport const w = (tx) => tx.delete(notesTable)\n`
      )
      const r = run(box, 'check', 'notes')
      assert.equal(r.code, 1)
      assert.match(r.out, /fail organisation: checked input\.orgId, transaction opened for context\.orgId/)
      assert.match(r.out, /fail outbox/)
      assert.match(r.out, /fail no other slice: query\.ts -> \.\.\/create-note\/handler\.ts/)
      assert.match(r.out, /fail Hono only in route\.ts: query\.ts import Hono/)
      assert.match(r.out, /fail query never writes: query\.ts calls \.delete\(/)
      put(
        'src/modules/notes/slices/create-note/handler.ts',
        handler
          .replace(/  const context = deps\.auth\.require\([^\n]*\n/, '')
          .replace('return deps.db.tx', 'const context = { actor: { id: "x" } }\n  return deps.db.tx')
      )
      assert.match(run(box, 'check', 'notes/create-note').out, /fail authorises first: no deps\.auth\.require/)
    })
  })

  it('refuses wrong usage with exit 2', () => {
    withApp((box) => {
      assert.equal(run(box).code, 2)
      assert.equal(run(box, 'module', 'Bad-Name').code, 2)
      assert.equal(run(box, 'new', 'tasks').code, 2)
      assert.equal(run(box, 'new', 'notes/x', '--kind', 'event').code, 2)
      assert.equal(run(box, 'new', 'notes/archive-note').code, 2)
    })
  })
})

describe('slice: module', () => {
  it('derives a module from the reference and wires the composition root and the schema list', () => {
    withApp((box) => {
      const dry = run(box, 'module', 'tasks', '--dry-run')
      assert.equal(dry.code, 0, dry.err)
      assert.match(dry.out, /would derive src\/modules\/tasks/)
      assert.equal(existsSync(path.join(box.project, 'src/modules/tasks')), false)
      assert.equal(file(box, 'src/app.ts'), FILES['src/app.ts'])

      const r = run(box, 'module', 'tasks')
      assert.equal(r.code, 0, r.err)
      for (const f of [
        'task.ts',
        'slices/create-task/handler.ts',
        'slices/list-tasks/query.ts',
        'slices/create-task/tool.ts',
        'seed.ts',
        'seed.test.ts'
      ]) {
        assert.ok(existsSync(path.join(box.project, 'src/modules/tasks', f)), f)
      }
      const handler = file(box, 'src/modules/tasks/slices/create-task/handler.ts')
      assert.match(handler, /export async function createTask\(input: CreateTaskInput, deps: Deps\)/)
      assert.match(handler, /deps\.auth\.require\(TASKS_WRITE, \{ orgId: input\.orgId \}\)/)
      assert.match(handler, /import \{ taskCreated \} from '\.\.\/\.\.\/events\.ts'/)
      assert.match(file(box, 'src/modules/tasks/schema.ts'), /pgSchema\('tasks'\)/)
      const seedTest = file(box, 'src/modules/tasks/seed.test.ts')
      assert.doesNotMatch(seedTest, /Lista zakupów/)
      assert.match(seedTest, /DEMO_TASKS/)
      assert.match(r.out, /seed\.test\.ts: left out 1 line/)
      const app = file(box, 'src/app.ts')
      assert.match(
        app,
        /import \{ TASKS_READ, TASKS_WRITE, tasks, tasksContracts \} from '\.\/modules\/tasks\/index\.ts'/
      )
      assert.match(app, /modules = \[notes, tasks\]/)
      assert.match(app, /contracts = \[notesContracts, tasksContracts\]/)
      assert.match(app, /scopes = \[NOTES_READ, NOTES_WRITE, TASKS_READ, TASKS_WRITE\]/)
      assert.match(file(box, 'src/database.ts'), /MODULE_SCHEMAS = \['notes', 'tasks'\]/)
      assert.match(r.out, /npm run db:generate -- --name tasks/)
      assert.match(r.out, /not formatted: the project has no node_modules\/prettier/)
      assert.equal(run(box, 'check', 'tasks').code, 0)

      const again = run(box, 'module', 'tasks')
      assert.equal(again.code, 1)
      assert.match(again.err, /src\/modules\/tasks exists/)
    })
  })

  it('says so when no module can serve as the reference', () => {
    withApp(
      (box) => {
        const r = run(box, 'conventions')
        assert.equal(r.code, 1)
        assert.match(r.err, /no module with a command slice/)
      },
      { 'src/modules/notes/slices/list-notes/query.ts': null, 'src/modules/notes/slices/list-notes/input.ts': null }
    )
  })
})

describe('slice: new', () => {
  it('derives a slice, refuses a route another slice serves and wires the module index and its tool list', () => {
    withApp((box) => {
      assert.equal(run(box, 'module', 'tasks').code, 0)
      const clash = run(box, 'new', 'tasks/complete-task', '--kind', 'command', '--tool')
      assert.equal(clash.code, 1)
      assert.match(clash.err, /POST \/ is served by create-task: pass --path/)

      const r = run(box, 'new', 'tasks/complete-task', '--kind', 'command', '--tool', '--path', '/complete')
      assert.equal(r.code, 0, r.err)
      const dir = 'src/modules/tasks/slices/complete-task'
      for (const f of ['input.ts', 'handler.ts', 'route.ts', 'handler.test.ts', 'tool.ts', 'tool.test.ts'])
        assert.ok(existsSync(path.join(box.project, dir, f)), f)
      assert.match(
        file(box, `${dir}/handler.ts`),
        /export async function completeTask\(input: CompleteTaskInput, deps: Deps\)/
      )
      assert.match(file(box, `${dir}/route.ts`), /method: 'POST', path: '\/complete'/)
      assert.match(file(box, `${dir}/tool.ts`), /name: 'tasks\.complete-task'/)
      const index = file(box, 'src/modules/tasks/index.ts')
      assert.match(
        index,
        /import \{ completeTaskContract, completeTaskRoute \} from '\.\/slices\/complete-task\/route\.ts'/
      )
      assert.match(index, /import \{ completeTaskTool \} from '\.\/slices\/complete-task\/tool\.ts'/)
      assert.match(index, /\.route\('\/', createTaskRoute\)\.route\('\/', completeTaskRoute\)/)
      assert.match(index, /tools: \[listTasksTool, createTaskTool, completeTaskTool\]/)
      assert.match(index, /routes: \[completeTaskContract, createTaskContract, listTasksContract\]/)
      assert.match(
        file(box, 'src/modules/tasks/slices/list-tasks/tool.test.ts'),
        /\['tasks\.complete-task', 'tasks\.create-task', 'tasks\.list-tasks'\]/
      )
      assert.match(r.out, /events: it publishes taskCreated/)
      assert.equal(run(box, 'check', 'tasks/complete-task').code, 0)

      const query = run(box, 'new', 'notes/list-open-notes', '--kind', 'query', '--path', '/open')
      assert.equal(query.code, 0, query.err)
      assert.equal(existsSync(path.join(box.project, 'src/modules/notes/slices/list-open-notes/tool.ts')), false)
      assert.match(
        file(box, 'src/modules/notes/slices/list-open-notes/query.ts'),
        /export async function listOpenNotes/
      )
      assert.match(
        file(box, 'src/modules/notes/index.ts'),
        /\.route\('\/', listNotesRoute\)\.route\('\/', listOpenNotesRoute\)/
      )
      assert.equal(run(box, 'new', 'notes/list-open-notes', '--kind', 'query', '--path', '/x').code, 1)
    })
  })

  it('refuses a slice in a module that does not exist', () => {
    withApp((box) => {
      const r = run(box, 'new', 'tasks/complete-task', '--kind', 'command')
      assert.equal(r.code, 1)
      assert.match(r.err, /derive the module first/)
    })
  })
})
