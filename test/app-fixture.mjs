/*
 * A small app in the shape of the Skribly app template for the tests of the slice and seed skills: a reference module
 * `notes` with a command slice (create-note, with its MCP tool) and a query slice (list-notes), its schema, seed,
 * seed test and index, the demo identity, the composition root and the database list of module schemas. The files
 * are short but keep every part the two scripts read, so a test can break one part and see the scripts react.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const header = (what) => `/*\n * ${what}\n */\n`

export const FILES = {
  'package.json': JSON.stringify({
    name: 'app',
    private: true,
    scripts: { 'lint:boundaries': 'x', typecheck: 'x', test: 'x' }
  }),
  '.dependency-cruiser.cjs':
    "module.exports = { forbidden: [{ name: 'slice-not-to-slice' }, { name: 'hono-only-in-route' }] }\n",
  'src/modules/README.md':
    '# Modules\n\nThe reference module is [`notes`](notes/README.md): copy its shape for a new module.\n',
  'src/demo-users.ts': `${header('demo-users.ts: the demo organisations and people.')}import { seedId } from '@skribly/core/server/seed'

export const DEMO_ORGS = {
  a: seedId('app:orgs', 1),
  b: seedId('app:orgs', 2)
} as const

export const DEMO_USERS = Object.freeze([
  user(1, 'Anna Nowak', 'anna@demo.test', DEMO_ORGS.a, 'owner'),
  user(2, 'Ben Carter', 'ben@demo.test', DEMO_ORGS.a, 'member'),
  user(3, 'Ewa Zielińska', 'ewa@demo.test', DEMO_ORGS.b, 'owner')
])
`,
  'src/database.ts': `${header('database.ts: the database of the app.')}export const MODULE_SCHEMAS = ['notes'] as const\n`,
  'src/app.ts': `${header('app.ts: the composition root.')}import { NOTES_READ, NOTES_WRITE, notes, notesContracts } from './modules/notes/index.ts'

export const modules = [notes]

export const contracts = [notesContracts]

export const scopes = [NOTES_READ, NOTES_WRITE]
`,
  'src/modules/notes/README.md': '# notes\n\nThe reference module.\n',
  'src/modules/notes/schema.ts': `${header('schema.ts of notes.')}import { sql } from 'drizzle-orm'
import { pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const NOTE_TITLE_MAX = 200

export const notesSchema = pgSchema('notes')

export const notesTable = notesSchema.table(
  'notes',
  {
    orgId: uuid('org_id').notNull(),
    id: uuid('id')
      .notNull()
      .default(sql\`uuidv7()\`),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    authorId: text('author_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3, mode: 'date' }).notNull().defaultNow()
  },
  (table) => []
)
`,
  'src/modules/notes/note.ts': `${header('note.ts: scopes and the note shape.')}export const NOTES_READ = 'notes.notes:read'
export const NOTES_WRITE = 'notes.notes:write'
export function toNote(row) {
  return row
}
`,
  'src/modules/notes/events.ts': `${header('events.ts: note.created.')}export const NOTE_CREATED = 'note.created'
export function noteCreated(note, meta) {
  return { type: NOTE_CREATED, note, meta }
}
`,
  'src/modules/notes/index.ts': `${header('index.ts: the public surface of notes.')}import { Hono } from 'hono'
import { defineModule } from '@skribly/core/server/app'
import { seeds } from './seed.ts'
import { createNoteContract, createNoteRoute } from './slices/create-note/route.ts'
import { createNoteTool } from './slices/create-note/tool.ts'
import { listNotesContract, listNotesRoute } from './slices/list-notes/route.ts'
import { listNotesTool } from './slices/list-notes/tool.ts'

export const notes = defineModule({
  name: 'notes',
  routes: new Hono().route('/', createNoteRoute).route('/', listNotesRoute),
  tools: [listNotesTool, createNoteTool],
  seeds
})

export const notesContracts = { module: 'notes', routes: [createNoteContract, listNotesContract] }
export { NOTES_READ, NOTES_WRITE } from './note.ts'
`,
  'src/modules/notes/seed.ts': `${header('seed.ts: the seeds of the notes module.')}import { defineSeeds } from '@skribly/core/server/seed'
import type { SeedContext } from '@skribly/core/server/seed'
import { DEMO_ORGS, DEMO_USERS } from '../../demo-users.ts'
import { notesTable } from './schema.ts'

interface DemoNote {
  orgId: string
  author: string
  title: string
  body: string
}

const authorIn = (orgId: string, role: string): string => {
  const user = DEMO_USERS.find((candidate) => candidate.orgId === orgId && candidate.role === role)
  if (user === undefined) throw new Error('No demo person.')
  return user.id
}

export const DEMO_NOTES: readonly DemoNote[] = Object.freeze([
  {
    orgId: DEMO_ORGS.a,
    author: authorIn(DEMO_ORGS.a, 'owner'),
    title: 'Lista zakupów',
    body: 'Mleko, chleb.'
  },
  { orgId: DEMO_ORGS.b, author: authorIn(DEMO_ORGS.b, 'owner'), title: 'Agenda for Monday', body: 'Plan the week.' }
])

const MINUTE = 60_000

async function demo({ db, clock, ids }: SeedContext): Promise<void> {
  const start = clock.now().getTime()
  const rows = DEMO_NOTES.map((note, index) => ({
    id: ids.uuid(),
    orgId: note.orgId,
    title: note.title,
    body: note.body,
    authorId: note.author,
    createdAt: new Date(start + index * MINUTE)
  }))
  await Promise.all(
    [DEMO_ORGS.a, DEMO_ORGS.b].map((orgId) =>
      db.tx(orgId, (tx) =>
        tx
          .insert(notesTable)
          .values(rows.filter((row) => row.orgId === orgId))
          .onConflictDoNothing()
      )
    )
  )
}

export const seeds = defineSeeds({
  minimal: async () => {},
  demo
})
`,
  'src/modules/notes/seed.test.ts': `${header('seed.test.ts of notes.')}import { notes } from './index.ts'
import { DEMO_NOTES } from './seed.ts'
import { notesTable } from './schema.ts'

it('writes the demo notes', async () => {
  expect(DEMO_NOTES.length).toBe(2)
  expect(titles).toEqual(expect.arrayContaining(['Lista zakupów', 'Agenda for Monday']))
  await resetDatabase({ schemas: ['notes'] })
  expect(notesTable.title).toBeDefined()
})
`,
  'src/modules/notes/slices/create-note/input.ts': `${header('input of create-note.')}import { z } from 'zod'
export const CreateNoteInput = z.object({ orgId: z.uuid(), title: z.string() })
`,
  'src/modules/notes/slices/create-note/handler.ts': `${header('the create-note command.')}import type { Deps } from '@skribly/core/server/app'
import { noteCreated } from '../../events.ts'
import { NOTES_WRITE, toNote } from '../../note.ts'
import { notesTable } from '../../schema.ts'
import type { CreateNoteInput } from './input.ts'

export async function createNote(input: CreateNoteInput, deps: Deps): Promise<unknown> {
  const context = deps.auth.require(NOTES_WRITE, { orgId: input.orgId })
  return deps.db.tx(input.orgId, async (tx) => {
    const [row] = await tx.insert(notesTable).values({ orgId: input.orgId, title: input.title, authorId: context.actor.id }).returning()
    const note = toNote(row)
    await deps.events.publish(tx, noteCreated(note, { id: deps.ids.uuid(), actor: context.actor }))
    return note
  })
}
`,
  'src/modules/notes/slices/create-note/handler.test.ts': `${header('test of create-note.')}import { createNote } from './handler.ts'\n`,
  'src/modules/notes/slices/create-note/route.ts': `${header('the HTTP face of create-note.')}import { Hono } from 'hono'
import { createNote } from './handler.ts'
import { CreateNoteInput } from './input.ts'

export const createNoteContract = { operationId: 'createNote', method: 'POST', path: '/', summary: 'Create a note' }

export const createNoteRoute = new Hono().on(createNoteContract.method, createNoteContract.path, async (c) => c.json(await createNote(CreateNoteInput.parse(await c.req.json()), c.var.deps)))
`,
  'src/modules/notes/slices/create-note/tool.ts': `${header('the MCP face of create-note.')}import { defineTool } from '@skribly/core/server/mcp'
import { createNote } from './handler.ts'
import { CreateNoteInput } from './input.ts'

export const createNoteTool = defineTool({
  name: 'notes.create-note',
  title: 'Create a note',
  description: 'Creates a note.',
  input: CreateNoteInput,
  kind: 'write',
  handler: createNote
})
`,
  'src/modules/notes/slices/create-note/tool.test.ts': `${header('test of the create-note tool.')}it('writes', () => {})\n`,
  'src/modules/notes/slices/list-notes/input.ts': `${header('input of list-notes.')}import { z } from 'zod'
export const ListNotesInput = z.object({ orgId: z.uuid() })
`,
  'src/modules/notes/slices/list-notes/query.ts': `${header('the list-notes query.')}import type { Deps } from '@skribly/core/server/app'
import { NOTES_READ, toNote } from '../../note.ts'
import { notesTable } from '../../schema.ts'
import type { ListNotesInput } from './input.ts'

export async function listNotes(input: ListNotesInput, deps: Deps): Promise<unknown> {
  deps.auth.require(NOTES_READ, { orgId: input.orgId })
  return deps.db.tx(input.orgId, async (tx) => (await tx.select().from(notesTable)).map(toNote))
}
`,
  'src/modules/notes/slices/list-notes/query.test.ts': `${header('test of list-notes.')}import { listNotes } from './query.ts'\n`,
  'src/modules/notes/slices/list-notes/route.ts': `${header('the HTTP face of list-notes.')}import { Hono } from 'hono'
import { ListNotesInput } from './input.ts'
import { listNotes } from './query.ts'

export const listNotesContract = { operationId: 'listNotes', method: 'GET', path: '/', summary: 'List notes' }

export const listNotesRoute = new Hono().on(listNotesContract.method, listNotesContract.path, async (c) => c.json(await listNotes(ListNotesInput.parse(c.req.query()), c.var.deps)))
`,
  'src/modules/notes/slices/list-notes/tool.ts': `${header('the MCP face of list-notes.')}import { defineTool } from '@skribly/core/server/mcp'
import { ListNotesInput } from './input.ts'
import { listNotes } from './query.ts'

export const listNotesTool = defineTool({
  name: 'notes.list-notes',
  title: 'List notes',
  description: 'Lists notes.',
  input: ListNotesInput,
  kind: 'read',
  handler: listNotes
})
`,
  'src/modules/notes/slices/list-notes/tool.test.ts': `${header('test of the list-notes tool.')}it('lists', () => {
  expect(names).toEqual(['notes.create-note', 'notes.list-notes'])
})
`
}

export function writeApp(root, overrides = {}) {
  for (const [file, text] of Object.entries({ ...FILES, ...overrides })) {
    if (text === null) continue
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}
