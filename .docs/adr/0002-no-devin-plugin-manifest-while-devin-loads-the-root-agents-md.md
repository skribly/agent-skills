---
status: accepted
date: 2026-12-04
decision-makers: the owner, delegated to the lead on 2026-12-03; accepted 2026-12-04
---

# No Devin plugin manifest while Devin loads the root AGENTS.md of a plugin as an always-on rule

## Context and Problem Statement

The plan item "Marketplace manifests generated from `skills.json`" has Claude, Codex, Cursor, Antigravity and Gemini
done; Devin is left. Devin's plugin format (docs.devin.ai/cli/extensibility/plugins/overview, read on 2026-11-27) is a
repository with `.devin-plugin/plugin.json`; only `name` is required, `skills` may point at `skills/`, and Devin falls
back to `.claude-plugin/plugin.json` when the Devin manifest is missing. But the same page says that "an `AGENTS.md`
at the plugin root is injected as an always-on rule in every session" and that Markdown files in `rules/` load as
triggered rules, and the manifest has no field that turns either off. Our root `AGENTS.md` is the guide for working
on this repository (its commands, folder map and rules), so a person who installs agent-skills as a Devin plugin
would get our contributor rules, about 1,000 tokens, in every session of their own project, and could be misled by
them. Because of the fallback, that already happens today to anyone who installs the repository as a Devin plugin.
Which way do Devin users install agent-skills?

## Considered Options

- **Keep the installer as the only Devin path**: no `.devin-plugin/plugin.json`; `agent-skills install --target devin`
  (skills in `.agents/skills`, read by the Devin CLI and Devin Desktop) stays the documented way, and the README says
  not to add the repository as a Devin plugin until Devin can skip the root rule.
- **Ship `.devin-plugin/plugin.json` and accept the root rule**, as the fallback does now.
- **Ship a generated plugin folder** `plugins/devin/` (its own manifest, a copy of `skills/`, no `AGENTS.md`), written
  by `manifest --write` and checked for drift, and point Devin at it with a `git-subdir` source.
- **Move the contributor guide out of the root `AGENTS.md`**, leaving a short text that is useful in any project.

## Decision Outcome

Chosen option: "Keep the installer as the only Devin path". It costs nothing, keeps every agent on the files it reads
today, and never puts our contributor rules into someone else's sessions. A plugin folder doubles every skill in the
repository (57 skills) for one agent, a manifest that accepts the root rule makes the leak official, and every other
agent we support reads the root `AGENTS.md` as the guide to this repository, so it cannot move.

- `manifest --check` gains a refusal of a `.devin-plugin/` folder, until this record is superseded.
- The README's Devin row and the plugin section say: install with `agent-skills install --target devin`; adding the
  repository as a Devin plugin also loads this repository's `AGENTS.md` into every session.

### Consequences

- Good, because a Devin user gets the skills and nothing else, and no manifest drifts.
- Bad, because Devin users have no `devin plugins install` line and update with `agent-skills update` instead.
- Neutral, because the plan item's Devin part is closed by this record, not by a manifest.

### Confidence

Medium: it rests on one documentation page of a product that changes often.

### Reopen when

Devin's plugin manifest gains a way to skip the root `AGENTS.md` (or a `rules` field like Cursor's), or the owner
wants a one-line Devin install enough to pay for a generated plugin folder.

### Exit plan

Add `.devin-plugin/plugin.json` to `PLUGIN_FILES` in `cli/lib/plugins.mjs`, generated like the Cursor one, and remove
the README warning.

### Confirmation

`manifest --check` fails when a `.devin-plugin/` folder exists (`REFUSED_PLUGIN_DIRS` in `cli/lib/plugins.mjs`,
tested in `test/plugins.test.mjs`), and the README's Devin row and plugin section say to install with
`agent-skills install --target devin`.
