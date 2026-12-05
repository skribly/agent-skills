---
name: deps-update
description: Upgrades dependencies safely for npm, pnpm, composer, pip, poetry and uv, listing outdated packages grouped by risk, reading changelogs and breaking changes for major bumps, and upgrading one group at a time with tests after each step and a clean commit per group. Use for "/deps-update", "$deps-update", "update dependencies", "upgrade packages", "bump Laravel/Django/React", "fix outdated packages", "dependabot is red".
license: MIT
compatibility: Requires Node.js 20+, git and the project's package manager (npm, pnpm, yarn, composer, pip or uv).
metadata:
  title: Safe dependency upgrades
  category: workflow
  tags: dependencies, upgrades, npm, composer, pip, semver
  version: 0.4.0
---

# Dependency updates

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Inventory

- `node scripts/stack.mjs` (path relative to this file): package managers, test and lint commands.
- `node scripts/outdated.mjs` runs the manager's outdated command and groups packages by patch, minor and major, with changelog links for majors. Dependencies must be installed first for accurate versions.
- Security first: if the `security-audit` skill is installed, run its `deps.mjs` and put vulnerable packages at the top of the plan.

## 2. Plan (show it, get OK)

One group per step, smallest risk first:
1. Patch updates of everything (one step).
2. Minor updates, grouped by ecosystem area (lint tooling, test tooling, runtime libraries).
3. Each major separately, or with its tightly coupled family (e.g. `react` + `react-dom` + `@types/react`; `laravel/framework` + first-party packages).

Do not mix upgrades with feature work. Respect version constraints and engines (Node, PHP, Python) declared by the project.

## 3. For each major: read before changing

- Open the changelog or upgrade guide (link from the script, the project's `UPGRADING.md`, release notes). Extract only the breaking changes that apply: grep the codebase for the removed or renamed APIs.
- Note required code changes, config changes and new minimum runtime versions. Ask if the runtime must change.

## 4. Upgrade and verify each step

- Use the manager (`npm install pkg@^X`, `pnpm up pkg@^X`, `composer require vendor/pkg:^X -W`, `poetry add pkg@^X`, `uv add 'pkg>=X'`) so the lockfile stays consistent; never hand-edit lockfiles.
- Apply the code changes, then run lint, types, tests and build (the `test-loop` skill helps). Fix real breakages; never silence them with skips or casts.
- Green: propose a commit for this group (`commit` skill; e.g. `chore(deps): upgrade react to 19`). Red and not fixable quickly: revert this group (`git checkout -- <manifest> <lockfile>` and reinstall), report it, continue with the next.

## 5. Finish

Re-run the outdated script and the security audit. Never `npm audit fix --force`, delete the lockfile, or bump runtime versions in CI or Docker without saying so.

No update bot yet: `node scripts/dependabot.mjs` prints the standard preset (every ecosystem and folder found, weekly, minor and patch grouped, majors alone, security updates grouped apart); `--write` writes `.github/dependabot.yml` after the person's OK.

## Report

A table of upgraded groups (from -> to, code changes needed, checks result, commit), groups skipped with the reason, and remaining outdated or vulnerable packages.
