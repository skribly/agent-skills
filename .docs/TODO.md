# agent-skills: TODO

Portable skills that carry the Skribly way of working into every coding agent. Repository `skribly/agent-skills`, a CLI repository.

Generated on 2026-12-05 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- 0.4.0 was released on 2026-12-05 and the repository is public under the MIT licence: 57 skills for 15 agents, the rule dictionary with `init` that learns a project, `train-skills`, the adapters and the plugin manifests (about 800 tests).
- The skills are described page by page on docs.skribly.pl.
- More skills from the survey of public skills follow the release.
- Progress, estimated: 67% (28 of 42 tasks done: plan 21 of 34, local 7 of 8; every task counts as one).

## Next

- [ ] **Local folder names.**
- [ ] **Agent setup in every repository.**
- [ ] **Run the first release train 0.3.**
- [ ] **agent-skills installs and updates itself from the public repository.**
- [ ] **agent-skills: authors, community files and a clean-clone check.**
- [ ] **agent-skills at the level of frontend-skills, for every technology.**
- [ ] **Cheap for agents, pleasant for people: measured.**
- [ ] **agent-skills made for Skribly Agent, and complete without it.**
- [ ] **Our own workflow skills: implement, report, improve, record docs, record changelog, run checks, gate the interface.**
- [ ] **The top 20 gaps of the skills survey.**
- [x] **Add `typecheck`, `lint` and `test:e2e`.** Done: `typecheck` runs `.tools/check-syntax.mjs`, `lint` runs oxlint with `--deny-warnings`, `test:e2e` runs `test/e2e/*.test.mjs`; `typecheck` and `lint` run in `npm run check`, and `test:e2e` runs on its own or through `npm run check:full`, which runs `check` and then the e2e tests.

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

- [x] **Unit tests for the small CLI helpers.** `cli/lib/json-file.mjs`, `cli/lib/paths.mjs` and the settings part of `cli/lib/fit.mjs` are only reached through whole CLI runs; their refusals (outside the project, symbolic links, broken JSON) get direct tests.
- [x] **Unit tests for doctor and project skills.** Checked on 2026-12-06: `doctor` runs in about twenty CLI tests (lang, skills-lock, test-guard, agent-files, one-copy, uninstall-gone and more) and `project list|enable|disable` in `test/project.test.mjs` and `test/init.test.mjs`, which cover their findings and output; no separate unit test is needed.

### Test guard (2026-11-29)

### Vendor skills (2026-11-21)

### Project knowledge for agents (2026-11-20)

- [ ] **With and without measurement.** Five to ten fixed tasks run with and without the rules and the graph, comparing tokens, time and correctness, published with the skill's evals. Harness ready (2026-12-03: six tasks in `skills/project-docs/evals/measure.json`, `scripts/measure.mjs` scores recorded runs); left: the paid runs themselves, started by a person, and the published table.
