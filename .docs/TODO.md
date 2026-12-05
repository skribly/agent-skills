# agent-skills: TODO

Portable skills that carry the Skribly way of working into every coding agent. Repository `skribly/agent-skills`, a CLI repository.

Generated on 2026-12-03 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- 55 skills, the rule dictionary with `init` that learns a project, `train-skills`, the adapters for every supported agent and the plugin manifests (about 700 tests).
- 0.4.0 is released together with the public repository; the skills are described page by page on docs.skribly.pl.
- More skills from the survey of public skills follow the release.
- Progress, estimated: 60% (25 of 42 tasks done: plan 20 of 34, local 5 of 8; every task counts as one).

## Next

- [ ] **Local folder names.** Waits for the owner: the folders are renamed only with every app that holds them closed; nothing in this repository depends on its folder name.
- [ ] **Agent setup in every repository.** This repository's part is in place: `agent-files` generates the pointer files and `--check` runs in `npm run check`, the `standard` skill names both, and `agent-skills uninstall --gone` (2026-12-03) clears the deleted-project records that kept `doctor` from a clean report; left: the run of `doctor` in every other repository.
- [ ] **Run the first release train 0.3.** This repository's part is done (`v0.3.0` tagged, the `compat.json` matrix test); left in core and ui: ui 0.3.0, the packages, the consumers and the train note.
- [ ] **agent-skills installs and updates itself from the public repository.** Built (npx install, `update`, the plugin manifests for Claude, Codex, Cursor, Antigravity and Gemini); left: the clean-container install and `update` after a tag, and real Codex and Gemini installs, all after the repository is public.
- [ ] **agent-skills: authors, community files and a clean-clone check.** Files and Dependabot are in; a clean clone of `develop` passed `npm ci && npm run check` on 2026-12-03 (809 tests pass, 1 skipped; public scan 0 hits); left: the same run in a clean container, and the labels, description, topics and social preview of the public repository.
- [ ] **agent-skills: audited, public with a fresh history, released as 0.4.0.** Waits for the owner's go; the tracked tree scans clean.
- [x] **agent-skills at the level of frontend-skills, for every technology.** 122 rules for 35 technologies, each with id, severity and source; `manifest --check --list` names every technology with its rules and skills; the same 17 agents as frontend-skills (15 install targets plus Amazon Q and Aider), each installed in a sandbox by the adapter tests.
- [ ] **Cheap for agents, pleasant for people: measured.** The Polish command line is complete (help, targets, install hints and the last init lines, 2026-12-03); left: the usability pass by a person who has not used it.
- [ ] **agent-skills made for Skribly Agent, and complete without it.** This repository's part is done: the findings file of `review` and `security-audit`, `project enable|disable --json`, `project export|import`; left in the Agent: offering the skills to every agent it runs, its e2e spec, and the clean-container comparison.
- [x] **Our own workflow skills: implement, report, improve, record docs, record changelog, run checks, gate the interface.** The scripts for the mechanical part of `improve`, `report` and `record-docs` are in, with `test/workflow-scripts.test.mjs`.
- [x] **The top 20 gaps of the skills survey.** All 20 done; item 4 closed with the Cursor and Antigravity manifests, and no Devin manifest by ADR 0002 (Devin reads the root `AGENTS.md`).
- [x] **Add `typecheck`, `lint` and `test:e2e`.**
- [x] **Add the quality gate: the `agent-skills rules --check` script.**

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

### Test guard (2026-11-29)

### Vendor skills (2026-11-21)

### Project knowledge for agents (2026-11-20)

- [x] **Rules generator.** A skill reads a repository (layout, naming, build and test commands, repeated patterns) and drafts AGENTS.md rules, each citing the files it came from; the draft goes out as a pull request, never straight to a branch.
- [x] **Standard before habit.** The generator marks rules derived from code that breaks the written standard, so a person chooses between the habit and the standard instead of copying debt.
- [ ] **With and without measurement.** Five to ten fixed tasks run with and without the rules and the graph, comparing tokens, time and correctness, published with the skill's evals. Harness ready (2026-12-03: six tasks in `skills/project-docs/evals/measure.json`, `scripts/measure.mjs` scores recorded runs); left: the paid runs themselves, started by a person, and the published table.
