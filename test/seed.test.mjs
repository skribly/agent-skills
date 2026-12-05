/*
 * Tests of the seed skill script on a small app in the template's shape: the schema is read into column roles,
 * inspect reports the anchors of the reference seed and a drift when one is gone, write builds a module's seed from
 * the reference with rows in both languages and organisations or refuses the rows with every problem listed,
 * appends to an existing seed without moving its rows, flags a seed test that names rows that are gone, and check
 * fails a seed with random ids, the real clock, literal ids, system() or an insert that does not skip existing rows.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { columnRoles, parseTables } from '../skills/seed/scripts/seed.mjs'
import { FILES, writeApp } from './app-fixture.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'seed', 'scripts', 'seed.mjs')
const run = (box, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--project', box.project], { encoding: 'utf8', env: box.env })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const file = (box, rel) => readFileSync(path.join(box.project, rel), 'utf8')
const put = (box, rel, text) => writeFileSync(path.join(box.project, rel), text)

const TASKS = {
  'src/modules/tasks/index.ts': `/*\n * index.ts of tasks.\n */\nimport { seeds } from './seed.ts'\nexport const tasks = defineModule({ name: 'tasks', seeds })\n`,
  'src/modules/tasks/schema.ts': `/*
 * schema.ts of tasks.
 */
export const tasksTable = tasksSchema.table(
  'tasks',
  {
    orgId: uuid('org_id').notNull(),
    id: uuid('id').notNull().default(sql\`uuidv7()\`),
    title: text('title').notNull(),
    body: text('body'),
    done: boolean('done').notNull().default(false),
    position: integer('position').notNull(),
    authorId: text('author_id').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('x').on(table.orgId)]
)
`
}

const ROWS = [
  { org: 'b', author: 'owner', lang: 'en', values: { title: 'Book the lunch', position: 1, done: false } },
  {
    org: 'a',
    author: 'member',
    lang: 'pl',
    values: {
      title: 'Podlać kwiaty',
      body: 'W poniedziałek.',
      position: 2,
      done: true,
      dueAt: '2026-02-01T10:00:00.000Z'
    }
  }
]

const withApp = (fn, overrides = TASKS) => {
  const box = sandbox()
  try {
    writeApp(box.project, overrides)
    fn(box)
  } finally {
    box.cleanup()
  }
}
const rowsFile = (box, rows, name = 'rows.json') => {
  const p = path.join(box.dir, name)
  writeFileSync(p, JSON.stringify({ rows }))
  return p
}

describe('seed: schema', () => {
  it('reads the columns of a tenant table and gives each its role', () => {
    const [table] = parseTables(TASKS['src/modules/tasks/schema.ts'])
    assert.equal(table.name, 'tasksTable')
    assert.equal(table.sqlName, 'tasks')
    const roles = columnRoles(table)
    assert.equal(roles.org.prop, 'orgId')
    assert.equal(roles.id.prop, 'id')
    assert.equal(roles.user.prop, 'authorId')
    assert.deepEqual(
      roles.time.map((c) => c.prop),
      ['createdAt']
    )
    assert.deepEqual(
      roles.values.map((c) => c.prop),
      ['title', 'body', 'done', 'position', 'dueAt']
    )
    assert.deepEqual(
      roles.required.map((c) => c.prop),
      ['title', 'position']
    )
  })
})

describe('seed: inspect', () => {
  it('reports the anchors, the identity, the column roles and a skeleton', () => {
    withApp((box) => {
      const r = run(box, 'inspect', '--module', 'tasks')
      assert.equal(r.code, 0, r.err)
      assert.match(r.out, /reference seed: src\/modules\/notes\/seed\.ts/)
      assert.match(r.out, /ok anchors/)
      assert.match(r.out, /organisations a: owner\/member; b: owner\); the seed writes to a, b/)
      assert.match(r.out, /position integer: value, required/)
      assert.match(r.out, /current seed: none/)
      assert.match(r.out, /"lang": "pl"/)
    })
  })

  it('reports a drift and refuses to write when the reference seed lost a part', () => {
    withApp((box) => {
      put(box, 'src/modules/notes/seed.ts', FILES['src/modules/notes/seed.ts'].replace('.onConflictDoNothing()', ''))
      const r = run(box, 'inspect', '--module', 'tasks')
      assert.equal(r.code, 1)
      assert.match(r.out, /drift: the reference seed no longer has onConflictDoNothing\(/)
      const w = run(box, 'write', '--module', 'tasks', '--rows', rowsFile(box, ROWS))
      assert.equal(w.code, 1)
      assert.match(w.err, /no longer has onConflictDoNothing\(/)
    })
  })
})

describe('seed: write', () => {
  it('lists every problem of the rows and writes nothing', () => {
    withApp((box) => {
      const bad = [
        { org: 'a', author: 'viewer', lang: 'pl', values: { title: 'x', colour: 'red' } },
        { org: 'c', author: 'owner', lang: 'pl', values: { title: 1, position: 'one' } }
      ]
      const r = run(box, 'write', '--module', 'tasks', '--rows', rowsFile(box, bad))
      assert.equal(r.code, 1)
      for (const problem of [
        /organisation a has no demo viewer/,
        /colour is not a value column/,
        /row 1: position is required/,
        /org "c" is not one of a, b/,
        /title is a string/,
        /position is a number/,
        /Polish and English/,
        /the seed writes to organisation b: give it at least one row/
      ]) {
        assert.match(r.err, problem)
      }
      assert.equal(run(box, 'check', '--module', 'tasks').code, 1)
    })
  })

  it('builds a seed from the reference with the rows of the module, then appends without moving rows', () => {
    withApp((box) => {
      const r = run(box, 'write', '--module', 'tasks', '--rows', rowsFile(box, ROWS))
      assert.equal(r.code, 0, r.err)
      const seed = file(box, 'src/modules/tasks/seed.ts')
      assert.match(seed, /^\/\*\n \* seed\.ts: the seeds of the tasks module/)
      assert.match(
        seed,
        /interface DemoTask \{\n {2}orgId: string\n {2}author: string\n {2}title: string\n {2}body\?: string\n {2}done: boolean\n {2}position: number\n {2}dueAt\?: string\n\}/
      )
      assert.match(seed, /const authorIn = /)
      assert.ok(
        seed.indexOf("title: 'Podlać kwiaty'") < seed.indexOf("title: 'Book the lunch'"),
        'organisation a comes first'
      )
      assert.match(
        seed,
        /const rows = DEMO_TASKS\.map\(\(task, index\) => \(\{\n {4}id: ids\.uuid\(\),\n {4}orgId: task\.orgId,/
      )
      assert.match(seed, /dueAt: task\.dueAt == null \? task\.dueAt : new Date\(task\.dueAt\)/)
      assert.match(seed, /authorId: task\.author,\n {4}createdAt: new Date\(start \+ index \* MINUTE\)/)
      assert.match(seed, /\.insert\(tasksTable\)/)
      assert.match(seed, /\.onConflictDoNothing\(\)/)
      assert.doesNotMatch(seed, /notes|Note/)
      const test = file(box, 'src/modules/tasks/seed.test.ts')
      assert.doesNotMatch(test, /Lista zakupów/)
      assert.match(test, /DEMO_TASKS/)
      assert.match(r.out, /derived src\/modules\/tasks\/seed\.test\.ts/)
      assert.match(r.out, /not formatted/)
      assert.equal(run(box, 'check', '--module', 'tasks').code, 0)

      const more = [
        { org: 'b', author: 'owner', lang: 'pl', values: { title: 'Kupić kawę', position: 3, done: false } }
      ]
      const before = seed.slice(0, seed.indexOf('\n])'))
      const a = run(box, 'write', '--module', 'tasks', '--rows', rowsFile(box, more, 'more.json'))
      assert.equal(a.code, 0, a.err)
      const after = file(box, 'src/modules/tasks/seed.ts')
      assert.ok(after.startsWith(before), 'the earlier rows are unchanged and first')
      assert.match(after, /title: 'Kupić kawę', position: 3, done: false \}\n\]\)/)
      assert.match(a.out, /extended src\/modules\/tasks\/seed\.ts: 1 demo row\(s\) appended/)

      const column = run(
        box,
        'write',
        '--module',
        'tasks',
        '--rows',
        rowsFile(
          box,
          [{ org: 'a', author: 'owner', lang: 'en', values: { title: 'x', position: 1, done: true, colourless: 1 } }],
          'c.json'
        )
      )
      assert.equal(column.code, 1)
    })
  })

  it('appends to the reference seed itself and refuses a row without a field every row has', () => {
    withApp((box) => {
      const short = run(
        box,
        'write',
        '--module',
        'notes',
        '--rows',
        rowsFile(box, [{ org: 'a', author: 'owner', lang: 'pl', values: { title: 'Bez treści' } }])
      )
      assert.equal(short.code, 1)
      assert.match(short.err, /the existing seed needs body in every row/)
      const ok = run(
        box,
        'write',
        '--module',
        'notes',
        '--rows',
        rowsFile(
          box,
          [{ org: 'b', author: 'owner', lang: 'en', values: { title: 'Packing list', body: 'Tent.' } }],
          'ok.json'
        )
      )
      assert.equal(ok.code, 0, ok.err)
      const seed = file(box, 'src/modules/notes/seed.ts')
      assert.ok(
        seed.startsWith(FILES['src/modules/notes/seed.ts'].slice(0, FILES['src/modules/notes/seed.ts'].indexOf('\n])')))
      )
      assert.match(seed, /title: 'Packing list', body: 'Tent\.' \}\n\]\)/)
    }, {})
  })

  it('exits 1 when the seed test still names rows a rebuild removed', () => {
    withApp((box) => {
      const r = run(
        box,
        'write',
        '--module',
        'notes',
        '--replace',
        '--rows',
        rowsFile(box, [
          { org: 'a', author: 'owner', lang: 'pl', values: { title: 'Nowa notatka', body: 'Treść.' } },
          { org: 'b', author: 'owner', lang: 'en', values: { title: 'New note', body: 'Text.' } }
        ])
      )
      assert.equal(r.code, 1)
      assert.match(r.out, /seed\.test\.ts still names demo rows that are gone: "Lista zakupów", "Agenda for Monday"/)
    }, {})
  })
})

describe('seed: check', () => {
  it('passes the reference and fails the faults that make a reseed differ', () => {
    withApp((box) => {
      assert.equal(run(box, 'check').code, 0)
      const base = FILES['src/modules/notes/seed.ts']
      const cases = [
        [base.replace('id: ids.uuid()', 'id: randomUUID()'), /fixed ids and clock: uses randomUUID\(\)/],
        [
          base.replace('const start = clock.now().getTime()', 'const start = new Date().getTime()'),
          /uses new Date\(\) without an argument/
        ],
        [base.replace('id: ids.uuid()', "id: '0190a1b2-0000-7000-8000-000000000001'"), /fail no literal ids/],
        [base.replace('db.tx(orgId, (tx) =>', "db.system('seed', (tx) =>"), /fail through tx/],
        [base.replace('.onConflictDoNothing()', ''), /fail seeding twice changes nothing/],
        [
          base.replace('DEMO_ORGS.b, author: authorIn(DEMO_ORGS.b', 'DEMO_ORGS.a, author: authorIn(DEMO_ORGS.a'),
          /warn organisations/
        ]
      ]
      for (const [text, expected] of cases) {
        put(box, 'src/modules/notes/seed.ts', text)
        assert.match(run(box, 'check', '--module', 'notes').out, expected)
      }
      put(box, 'src/modules/notes/seed.ts', base)
      put(box, 'src/modules/notes/index.ts', FILES['src/modules/notes/index.ts'].replace(/\n  seeds\n/, '\n'))
      const r = run(box, 'check', '--module', 'notes')
      assert.equal(r.code, 1)
      assert.match(r.out, /fail registered/)
    }, {})
  })

  it('refuses wrong usage with exit 2', () => {
    withApp((box) => {
      assert.equal(run(box).code, 2)
      assert.equal(run(box, 'write', '--module', 'tasks').code, 2)
      assert.equal(run(box, 'inspect').code, 2)
      assert.equal(run(box, 'check', '--module', 'Tasks!').code, 2)
    })
  })
})
