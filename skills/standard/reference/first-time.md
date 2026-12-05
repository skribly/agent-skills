# Bringing a repository to the standard for the first time

A repository without a `.tools/` folder is not on the standard yet. The `standard` script says so and stops.

## What the standard is made of

- A fixed tree: `README.md` in the order of the README template, `AGENTS.md` (the one instruction file), `CLAUDE.md` holding only `@AGENTS.md`, `CHANGELOG.md`, `SECURITY.md`, `catalog-info.yaml`, `.editorconfig`, `.nvmrc`, and a `.docs/` folder with `TODO.md` and `archive/`. A code repository adds `.docs/adr/`, `.docs/how-to/`, `.docs/reference/`, `.claude/agents/` and the hooks in `.tools/hooks`.
- Uniform npm scripts: `setup` (sets `core.hooksPath` to `.tools/hooks`), `check`, `format`, `format:check`, and where the tool exists `build`, `test`, `lint`, `typecheck`.
- Tools in `.tools/`: `check-standard.mjs`, `check-headers.mjs`, `check-licenses.mjs`, `check-build.mjs`, `check-branch-flow.mjs`, `guard-self-test.mjs`, the hooks, `gitleaks.toml`, and for public sites `check-wording.mjs` with its list. `.tools/synced-from.json` records the core commit they came from.
- A header block comment at the top of every source file, and a build output with no comments or source maps.
- The per-agent files generated from `AGENTS.md` by `agent-skills agent-files` (`CLAUDE.md` and the Copilot pointer; no skill copies). Skills are installed once per person, in user scope: `agent-skills install --target claude,codex,cursor,copilot`.

## Where the tools come from

The tools are not written per repository. They live in `skribly/core` (`.tools/`) and are copied into each repository by core's `sync-tools` script (`node .tools/sync-tools.mjs <folder>` run inside the core repository). It records the source commit in `.tools/synced-from.json` and commits nothing; the builder of the target repository reviews the copy and commits it on a short branch.

Only someone who holds `skribly/core` can run it. An agent that works in another repository cannot: do not write the tools by hand and do not copy them from another repository. Tell the user that the repository needs `sync-tools` from core and which folder to pass; then rerun the `standard` script once the folder exists.

## After the tools are in

Run `node scripts/standard.mjs --project <dir>` again and follow the repair loop in `SKILL.md`: one failed check at a time, fixed at its source.
