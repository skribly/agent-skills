---
name: slice
description: Scaffolds a command or query slice, or a whole new module, in an app made from the Skribly app template by deriving it from the app's own reference module at run time (no copied conventions) - plain (input, deps) functions, the input.ts, handler.ts or query.ts, route.ts split, the handler that authorises first and opens one tenant transaction for the organisation it checked, no slice importing another, the outbox for a command, the MCP tool.ts when asked, the seed, and the swap-a-dependency recipe. Use for "/slice", "$slice", "add a slice", "new command slice", "new query", "add an endpoint to the module", "new module", "dodaj slice", "nowy moduł", "swap a dependency", "replace this library".
license: MIT
compatibility: Requires Node.js 20+ and an app made from the Skribly app template (src/modules with a reference module, @skribly/core installed).
metadata:
  title: Vertical slice
  category: workflow
  tags: slice, module, scaffold, architecture, mcp, outbox
  stacks: skribly-app
  version: 0.4.0
---

# Slice

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; code, comments and docs in English.

## 0. Read the live reference, never a copy

This skill holds no copy of the conventions. The app's own reference module (`src/modules/notes` in the template: one command slice, one query slice) is the source, with the ADRs it cites and the core server kit in `node_modules/@skribly/core`.

1. `node scripts/slice.mjs conventions --project <app>` (path relative to this file). It names the reference, lists its slice and module files, checks the shape in the reference now, lists the boundary rules, the scripts, the files to read and the ADRs the reference cites (core's are in the core repository it names). A `fail` line there means the reference itself moved: stop and tell the user.
2. Read what it lists before you write: the reference module's `README.md` (the rules of a module and its Replaceability section), both reference slices, `src/modules/README.md`, `.dependency-cruiser.cjs`, `.docs/how-to/`. If this file and the reference disagree, the reference wins.

## 1. Pick the shape

- Command (a write: returns the minimum, publishes its event) or query (a read: never writes). One slice is one use case named `verb-noun`, for example `complete-task`, `list-open-tasks`.
- A new module only for a new owner of data with its own Postgres schema; otherwise add a slice to the module that owns the data.
- `tool.ts` (its MCP face) only when the user asks for agent access; a write tool is confirmed by the person before it runs.

## 2. Scaffold

- New module: `node scripts/slice.mjs module <name> [--entity <singular>]`. It derives the whole reference module under the new names (the template's rule: a new module starts as a copy of the reference) and adds it to `src/app.ts`. Names are one word: the URL segment `/api/v1/<name>/` and the Postgres schema.
- New slice: `node scripts/slice.mjs new <module>/<slice> --kind command|query [--tool] [--method POST --path /complete]`. It derives the slice from the reference slice of that kind and adds its route (and tool) to the module's `index.ts`. A method and path another slice serves is refused: pass `--path`.
- `--dry-run` lists the files first; `--no-wire` leaves `index.ts` and `app.ts` alone. Files are formatted with the project's Prettier.

## 3. Make it yours

The derived files are the reference under new names. Change the content, keep the shape (the script prints what to rewrite):

1. `input.ts`: the Zod input, always with the `orgId` of the resource.
2. `handler.ts` or `query.ts`: a plain `(input, deps) => result` function. First `deps.auth.require(<scope>, { orgId })` with the organisation of the resource, then one `deps.db.tx(orgId, fn)` for that same organisation; never `system()`. A command writes its rows and publishes its own event (in `events.ts`) with the `tx` inside the transaction (the outbox); a query only reads.
3. `route.ts`: the only file that touches Hono; it parses and calls the function, it never authorises alone. Rewrite summary and description.
4. Tests: the slice's cases, including an anonymous request (401) and a signed-in actor without the scope (403).
5. Never import another slice: what two slices share goes into the module (`<entity>.ts`, `schema.ts`, `events.ts`).

For a new module also: the schema and its migration (`npm run db:generate -- --name <module>`, completed by `.docs/how-to/migrations.md`, row-level security text included), the module README (Replaceability), and the seed with the `seed` skill.

## 4. Check

Run in the app, in order, and report each real result: `npm run contracts` (OpenAPI file and client), `npm run lint:boundaries`, `npm run typecheck`, `npm test`, then `node scripts/slice.mjs check <module>[/<slice>]`, which checks what the boundary rules cannot see (authorise first, the organisation of the transaction, the outbox, a query never writes, literal tool texts). Fix the code, never a rule; after three failed attempts at one problem, stop and report.

## Swap a dependency

To replace a library behind a slice (a mail provider, a queue, an SDK), follow [reference/swap-a-dependency.md](reference/swap-a-dependency.md): branch by abstraction, the app keeps building and releasing at every step.

## Never

- Copy code from another slice by hand or import across slices; edit `.dependency-cruiser.cjs`, a test or the reference module to pass.
- Put a vendor SDK, `pg` or `node:` modules in a module; they belong in the kit, `src/adapters/` or `src/integrations/`.
- Commit or push without the user's OK.

## Report

At most 6 lines: what was derived (module or slice, kind, tool), the files to rewrite that are still the reference's, each check with its real result, and what is left (migration, seed, pages).
