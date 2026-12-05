---
status: accepted
date: 2026-11-11
decision-makers: the maintainers of agent-skills; a later record reverses it by superseding this one
---

# Run the Agent Skills reference validator with Python in CI

## Context and Problem Statement

The release work asks CI to run the reference validator of the Agent Skills specification on every skill. That validator is `skills-ref` in the folder `skills-ref/` of https://github.com/agentskills/agentskills: a Python 3.11+ package (dependencies `click` and `strictyaml`) whose README installs it from source with pip or uv and names no npm or PyPI release. This repository is a Node CLI with no runtime dependency. May a Python toolchain enter CI, and how?

## Considered Options

* Install `skills-ref` in CI from the specification's repository at a pinned commit, into a virtual environment made with the runner's own `python3`, in the Linux job only.
* Install the PyPI package `skills-ref` (0.1.1, uploaded 2026-01-10).
* Install the npm package `skills-ref` (0.1.5).
* Do not run the reference validator; rely on `manifest --check` alone.

## Decision Outcome

Chosen option: "Install from the specification's repository at a pinned commit, Linux job only", because it is the source the specification itself names (https://agentskills.io/specification, section Validation), the pin makes the run repeatable, and the runner's preinstalled `python3` needs no new action, permission or secret. The PyPI upload names the same author but links a repository that answers 404 and is not named by the README: not confirmed as the reference. The npm package is published by an unrelated maintainer: not the reference. Skipping the validator leaves no outside check that our Node limits read the specification the same way.

### Consequences

* Good, because every skill is checked by the specification's own code, beside the Node limits of `manifest --check`.
* Good, because nothing changes for a contributor: `npm run check` stays Node only, and `node .tools/validate-skills.mjs` says when the validator is missing and exits 0.
* Bad, because CI downloads Python packages (`click`, `strictyaml`, `hatchling` for the build) from PyPI on every run, unpinned below the top level.
* Bad, because the README of `skills-ref` says it is "intended for demonstration purposes only"; a change there can fail our CI without a change here, which is why the commit is pinned.

### Confidence

Medium: the source and the install were read on 2026-11-11 from the repository itself, but the validator was not run locally in this task (the sandbox refused to install outside code), so its first run is in CI or on the owner's machine.

### Reopen when

The specification publishes an official package (PyPI, npm or a binary) or a Node validator, or `skills-ref validate` and `manifest --check` disagree on a skill.

### Exit plan

Delete the "Agent Skills reference validator" step from `.github/workflows/ci.yml`; `.tools/validate-skills.mjs` and `manifest --check` stay and keep the local check, untouched.

### Confirmation

The CI step "Agent Skills reference validator" (Linux, Node 22) runs `node .tools/validate-skills.mjs --require`; `test/spec-limits.test.mjs` covers the script and the Node limits.

## More Information

Sources, read 2026-11-11: https://agentskills.io/specification; https://github.com/agentskills/agentskills/tree/main/skills-ref (README, `pyproject.toml` version 0.1.0, commit `83021e2be457a9b6679148719c1f6074f0ad975e` of 2026-11-04); https://pypi.org/pypi/skills-ref/json; https://registry.npmjs.org/skills-ref. The pin and the install command are kept in `.docs/reference/adapters.md`.
