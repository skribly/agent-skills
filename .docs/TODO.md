# agent-skills: TODO

Portable skills that carry the Skribly way of working into every coding agent. Repository `skribly/agent-skills`, a CLI repository.

Generated on 2026-12-11 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- 0.4.0 was released on 2026-12-05 and the repository is public under the MIT licence: 57 skills for 15 agents, the rule dictionary with `init` that learns a project, `train-skills`, the adapters and the plugin manifests (about 800 tests).
- The skills are described page by page on docs.skribly.pl.
- More skills from the survey of public skills follow the release.
- Progress, estimated: 67% (35 of 52 tasks done: plan 26 of 42, local 9 of 10; every task counts as one).

## Next

- [ ] **Local folder names.**
- [ ] **Agent setup in every repository.**
- [ ] **Run the first release train 0.3.**
- [ ] **agent-skills installs and updates itself from the public repository.**
- [ ] **Cheap for agents, pleasant for people: measured.**
- [ ] **agent-skills made for Skribly Agent, and complete without it.**
- [ ] **One plugin over four manifests.**
- [ ] **Eval sets with trigger and near-miss prompts.**
- [ ] **The portable guard hook.**
- [ ] **Provenance and `audit <path|repo>`.**
- [ ] **`doctor` warns when `CLAUDE.md` hides `AGENTS.md`.**
- [ ] **agent-skills on train 0.5 and its docs.**
- [ ] **agent-skills follows the spec and validates task folders.**
- [ ] **One rule set for the extension and the `wcag-audit` skill.**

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

- [ ] **With and without measurement.** Five to ten fixed tasks run with and without the rules and the graph, comparing tokens, time and correctness, published with the skill's evals. Harness ready (2026-12-03: six tasks in `skills/project-docs/evals/measure.json`, `scripts/measure.mjs` scores recorded runs); left: the paid runs themselves, started by a person, and the published table.


### Graphics and asset generation with Blender and other tools (proposal, 2026-12-24)

- [ ] **Proposal, to decide: a skill for generating missing graphics and assets with Blender and other graphics programs.** Not planned for implementation yet; first decide whether to add it. The skill would describe the whole process for an agent: list the graphics that are needed but missing, generate each one from a spec through one interface with interchangeable backends (Blender run headless from a Python script with a scene template and parameters, Inkscape or ImageMagick for SVG and conversions, an image model for illustrations), and leave every result as a draft for a person to accept or reject, with the tool and parameters recorded so it can be made again. The main entry of this proposal, with the UI and CMS parts, is in the local tasks of `skribly/ui`.
