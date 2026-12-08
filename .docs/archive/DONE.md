# Done

Finished work that has left `.docs/TODO.md`, newest first, one dated line each. Generated with the roadmap; do not edit.

## Steps and waves

- 2026-11-11 `@skribly/core` 0.3.0

## Local tasks

- 2026-12-08 **Unit tests for the small CLI helpers.** `cli/lib/json-file.mjs`, `cli/lib/paths.mjs` and the settings part of `cli/lib/fit.mjs` are only reached through whole CLI runs; their refusals (outside the project, symbolic links, broken JSON) get direct tests.
- 2026-12-08 **Unit tests for doctor and project skills.** Checked on 2026-12-06: `doctor` runs in about twenty CLI tests (lang, skills-lock, test-guard, agent-files, one-copy, uninstall-gone and more) and `project list|enable|disable` in `test/project.test.mjs` and `test/init.test.mjs`, which cover their findings and output; no separate unit test is needed.
- 2026-12-04 **Rules generator.** A skill reads a repository (layout, naming, build and test commands, repeated patterns) and drafts AGENTS.md rules, each citing the files it came from; the draft goes out as a pull request, never straight to a branch.
- 2026-12-04 **Standard before habit.** The generator marks rules derived from code that breaks the written standard, so a person chooses between the habit and the standard instead of copying debt.
- 2026-12-03 **Test guard hook.** A second PreToolUse hook beside the delete guard (`agent-skills hooks install --test-guard`, wired for the same agents by `cli/lib/agent-guard.mjs`). It blocks an edit of an existing test file that removes or weakens an assertion, adds `.skip`/`.only`/`xit`/`skip()`, raises a timeout or runs `--updateSnapshot`, and answers the agent with the reason (exit 2 or the agent's own format) so it asks the person. The rule of `test-loop` becomes enforced instead of only written; tests with fixtures for each blocked case and for edits that must pass.
- 2026-12-03 **Docs and doctor for the test guard.** EN and PL pages in skriblyDocs next to the delete guard, and `doctor` reports where it is wired and where it cannot run.
- 2026-12-01 **Read a multi-line description in front matter.** vercel-labs/agent-skills writes `description:` as a folded value over several lines (vercel-composition-patterns); the reader refuses it, so that skill cannot be installed.
- 2026-12-01 **Drift check.** A CI-friendly check reports when code no longer matches a rule (a renamed folder, a removed command), so the rule or the code is fixed.
- 2026-12-01 **Knowledge graph pilot.** Try Graphify on two repositories: check its licence, what it sends to a model for documents and images, and whether it reads our templates; keep it only if a measured run shows a gain. 2026-11-29: licence Apache-2.0, code stays local, documents and images can go to a model unless `--code-only`; templates are ordinary documents. Not kept; ADR 0004; the measured run is the next task.
