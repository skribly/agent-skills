---
name: seed
description: Writes or extends the deterministic seeds of a module in an app made from the Skribly app template (seed:minimal and seed:demo, fixed ids and a fixed clock, demo rows in Polish and English for the demo organisations, written through the tenant transaction so row-level security holds), by reading the app's own reference seed, its demo identity and the module's schema at run time instead of carrying a copy. Use for "/seed", "$seed", "seed this module", "add demo data", "write the seeders", "extend the demo seed", "dane demo", "dodaj seedy", "seed:demo". Not for "seeding a random number generator".
license: MIT
compatibility: Requires Node.js 20+ and an app made from the Skribly app template (src/modules with a reference module and its seed.ts, @skribly/core installed).
metadata:
  title: Module seeds
  category: workflow
  tags: seed, demo-data, fixtures, i18n, tenancy
  stacks: skribly-app
  version: 0.4.0
---

# Seed

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; code and comments in English, demo text in Polish and English.

## 0. Read the live seed, never a copy

The reference module's `seed.ts` (`src/modules/notes/seed.ts` in the template) is the shape, `src/demo-users.ts` the demo organisations and people, the target module's `schema.ts` the columns, and the seed part of the kit (`node_modules/@skribly/core/src/server/seed/index.ts`) the rules: `defineSeeds({ minimal, demo })`, ids `seedId('<module>:<level>', n)` from the context, a clock fixed at the seed start.

`node scripts/seed.mjs inspect --module <m> --project <app>` (path relative to this file) prints all of that, checks that the reference still has the parts the script builds on, gives each column its role (id, organisation, person, time, value, required) and prints a rows-file skeleton. A `drift` line means the reference changed shape: write the seed by hand from it and tell the user.

## 1. Write the rows

Make a rows file from the skeleton, in a scratch folder outside the repository:

```json
{ "rows": [{ "org": "a", "author": "owner", "lang": "pl", "values": { "title": "...", "done": false } }] }
```

- `org` is a key of `DEMO_ORGS`, `author` the role of a demo person in that organisation, `lang` `pl` or `en`. Rows in both languages and in every organisation the seed writes to.
- `values` holds the value columns; ids, the organisation, the person and the times come from the seed context. Text is neutral and believable, never a real person, client or employer.
- `minimal` is what the module needs to run at all; the script leaves it empty, as the reference does. Write minimal rows by hand only when the module cannot start without them.

## 2. Create or extend

`node scripts/seed.mjs write --module <m> --rows <file> [--dry-run]`.

- No `seed.ts`, or `--replace`: the reference's `seed.ts` under the module's names, with its row interface, demo array and row mapping rebuilt for the module. A missing `seed.test.ts` is derived from the reference's.
- An existing `seed.ts` is extended: the rows are appended to its demo array, so the ids of the rows already there never move. A new column needs `--replace`, which rebuilds the array from the rows file in organisation order, so ids can move: put every row in the file and say so in the report.
- It refuses rows that fail validation and lists every problem. It exits 1 when `seed.test.ts` still names demo rows that are gone; change those lines.
- More than one tenant table: `--table <export>`. A person column with another name: `--user-column <property>`.

## 3. Check

Run in the app and report each real result: `npm test` (the seed test proves fixed ids, both organisations and that seeding twice changes nothing), `npm run db:reset` twice gives the same ids when Docker or PGlite is set up, then `node scripts/seed.mjs check [--module <m>]`, which checks the conventions in every module: both levels registered in `index.ts`, no `Math.random`, `Date.now()`, `new Date()` or `randomUUID`, no literal ids, writes only through `tx`, an insert that skips existing rows, and demo rows in two organisations and in Polish.

## Never

- Seed through `db.system()`, read the real clock or make random ids: a reseed must give the same rows on every machine.
- Insert a new row in the middle of a demo array (the ids after it would move), or edit the reference module to make the script pass.
- Commit or push without the user's OK.

## Report

At most 5 lines: the module, rows written or appended (by language and organisation), each check with its real result, and what needs a person (a drift in the reference, a test to change).
