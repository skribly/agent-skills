---
status: accepted
date: 2026-12-11
decision-makers: the lead, on the owner's delegation of 2026-12-10
---

# One plugin over the Agent Plugins root manifest, with a hooks file that runs nothing by default

## Context and Problem Statement

W3-A-T22 asks for one plugin over every agent's manifest: the vendor-neutral Agent Plugins 1.0.0 manifest
(`plugin.json` at the root, read by Cursor and the other members of the specification) and the `hooks/hooks.json`
file that Claude Code, Codex and Gemini CLI read from a plugin, generated with the other manifests from one source.
Both are new root entries of a `cli` repository, which the shared standard check does not list. And a plugin hook runs
in every session of everyone who adds the plugin, without the explicit `agent-skills hooks install` the guards need
today. What goes into the two files, and why do they stay at the root?

## Considered Options

- **Root `plugin.json` and `hooks/hooks.json`, generated, the hooks file empty** until a portable guard is reviewed.
- **Root `plugin.json` and `hooks/hooks.json` with the delete guard wired in**, so the plugin installs it.
- **No root manifest**: keep the five agent folders and leave the Agent Plugins readers to `agent-skills install`.

## Decision Outcome

Chosen option: "Root `plugin.json` and `hooks/hooks.json`, generated, the hooks file empty". The Agent Plugins 1.0.0
schema is closed, so `plugin.json` holds only `$schema`, `name`, `version`, `description`, `author`, `homepage`,
`repository`, `license` and `keywords`, built from the same `common` object as the other manifests; `skills/` is
found by default and there is no `mcp.json`. `hooks/hooks.json` is generated from `PLUGIN_HOOKS` in
`cli/lib/plugins.mjs`, which lists no hook: the delete guard and the test guard stay opt-in through
`agent-skills hooks install`, and the portable guard of W3-A-T24, a sensitive change that waits for the owner's
reading, is the first entry it will carry. Agent-specific skill fields stay out of the shared files: the installer
adds `disable-model-invocation` to each agent's copy of a manual skill, and `manifest --write` writes Codex's
`agents/openai.yaml`.

Both root entries are listed under `skribly.rootExceptions` in `package.json`, pointing at this record:
`plugin.json` and `hooks/` stay at the root because that is where the agents look for them.

### Consequences

- Good, because one `manifest --write` keeps seven files in step and `manifest --check` fails on drift.
- Good, because adding the plugin starts no hook a person did not ask for.
- Bad, because the plugin route does not install the guards; a person still runs `agent-skills hooks install`.
- Neutral, because Cursor keeps its own `.cursor-plugin/plugin.json`, whose `rules: []` stops the rule dictionary
  from loading as always-on rules.

### Confidence

Medium: the Agent Plugins specification is new (1.0.0, with hooks only in a working draft), and each agent's handling
of an empty hooks file was read from documentation, not tried in every agent.

### Reopen when

W3-A-T24's portable guard is read by the owner and merged, the Agent Plugins specification standardises hooks, or an
agent rejects a plugin whose hooks file lists no hook.

### Exit plan

Add the hook to `PLUGIN_HOOKS` and run `manifest --write`; to drop a file, remove it from `PLUGIN_FILES`, delete it
and its `rootExceptions` entry.

### Confirmation

`node --test test/manifests.test.mjs` checks that `plugin.json` holds only the Agent Plugins fields with the shared
values, that `hooks/hooks.json` lists exactly `PLUGIN_HOOKS`, and that no source `SKILL.md` carries an agent-specific
field; `manifest --check` in `npm run check` fails when any generated file drifts; `claude plugin validate .` passes in
`test/plugins.test.mjs` when the Claude Code CLI is installed.
