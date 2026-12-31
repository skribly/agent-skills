# agent-skills: TODO

Portable skills that carry the Skribly way of working into every coding agent. Repository `skribly/agent-skills`, a CLI repository.

Generated on 2026-12-31 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- 0.7.0 was released on 2026-12-30 and the repository is public under the MIT licence: 65 skills for 15 agents, the optional work record hook, the catalogue over MCP (`agent-skills mcp`), the validator of task folders and the portable guard.
- The skills are described page by page on docs.skribly.pl.
- More skills from the survey of public skills follow.
- Progress, estimated: 83% (44 of 53 tasks done: plan 35 of 42, local 9 of 11; every task counts as one).

## Who can take what

| Who | Open tasks | Start with |
| --- | --- | --- |
| An agent alone | 2 | Cheap for agents, pleasant for people: measured.<br>agent-skills made for Skribly Agent, and complete without it. |
| Any person | 3 | agent-skills installs and updates itself from the public repository.<br>With and without measurement.<br>Decide on a skill for generating graphics. |
| The maintainer | 2 | Local folder names.<br>Run the first release train 0.3. |

## Next

- [ ] **Local folder names.**
- [ ] **Run the first release train 0.3.**
- [ ] **agent-skills installs and updates itself from the public repository.**
- [ ] **Cheap for agents, pleasant for people: measured.**
- [ ] **agent-skills made for Skribly Agent, and complete without it.**

## Standards

- Built on `@skribly/core` and `@skribly/ui`; every screen looks like ui.skribly.pl and skribly.pl, with no own colours or component CSS where the kit has one.
- Modular monolith in vertical slices: one public `index.ts` per module, one composition root, boundary checks in CI.
- English for code, names, docs and commits; every user-facing text in Polish and English language files with the same keys.
- One multi-line header comment per file and no other comment (`node .tools/check-comments.mjs`); builds ship no comments and no public source maps.
- Work lands on `develop` through short branches; `main` takes only merges from `develop`. Conventional Commits, no AI trailers, explicit paths staged.
- The same scripts everywhere (`setup`, `dev`, `build`, `start`, `typecheck`, `lint`, `format`, `format:check`, `test`, `test:e2e`, `check`; apps also `db:migrate`, `db:seed`, `db:reset`), the Prettier and oxlint presets of core, Node 26.
- Apps start on a clean machine with `npm run setup && npm run dev`: plain SQL migrations, a base seed and a demo seed in Polish and English.
- Ready for phones: every screen works at 390 px, apps install as web apps, card collections become the kit's swipe rows.
- Public pages: SEO, WCAG 2.2 AA as a target, Lighthouse budgets; never a price, a client or an employer.
- Docs move with the code: language files, `.docs/`, `CHANGELOG.md` and the docs.skribly.pl page change in the same merge.
- `AGENTS.md` is the one instruction file; the files each coding agent reads are generated from it.

## Local tasks

The repository's own tasks, kept by the generator: `- [ ] **Title.** One or two sentences.` under `###` headings. A ticked task moves to `.docs/archive/DONE.md` with the date on the next run.

### Hardening (2026-12-06)

### Test guard (2026-11-29)

### Vendor skills (2026-11-21)

### Project knowledge for agents (2026-11-20)

- [ ] **With and without measurement.** The harness and six tasks are ready (`scripts/measure.mjs`), and only the static evals have run. Left: the paid live runs, for the rebuilt skills too, started by a person, and the published table. Who: person.

### Graphics and asset generation with Blender and other tools (proposal, 2026-12-24)

- [ ] **Decide on a skill for generating graphics.** The proposal of 2026-12-24: a skill that lists missing graphics, makes each from a spec with Blender, Inkscape, ImageMagick or an image model, and leaves drafts for a person. Nothing is built. Who: person.
