---
name: upgrade
description: Moves a project to a new major version of its framework or runtime (Next.js, React, Angular, Laravel, Django, Rails, Spring Boot, Node, PHP, Python) with the target version's own migration guide, one area at a time, each with a failing test first and a check with the person before the next area. Use for "/upgrade", "$upgrade", "upgrade to Next.js 16", "migrate to Laravel 12", "move us to Django 5", "major version upgrade", "follow the migration guide". Not for routine patch and minor bumps (deps-update).
license: MIT
compatibility: Requires git and the project's package manager; reads the vendor's migration guide on the web or in the installed package.
metadata:
  title: Major upgrade by the migration guide
  category: workflow
  tags: upgrade, migration, major, framework
  version: 0.4.0
---

# Upgrade

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once. The `AGENTS.md` docs index (`agent-skills init`) names the installed version and its docs.

## 1. Scope (show it, get OK)

- From and to: the installed version (lock file, not the range) and the target the person named; never skip a major unless the guide says it is safe.
- The guide: the target version's migration guide from the vendor (`node_modules/<pkg>` docs first, then the vendor site for that exact version), and the vendor's own tool when one exists (`next upgrade`, `ng update`, codemods, `rector`, `django-upgrade`, `rails app:update`, OpenRewrite). Read the tool's plan before you run it.
- Areas: split the guide into areas that fit one commit each (config and build, routing, data and ORM, auth, templates or components, tests, CI and runtime image). List only the breaking changes that apply: grep the code for each removed or renamed API.
- A clean branch from the base (`task` skill), green checks before you start; record the baseline (tests, build, warnings count).

## 2. Each area, in order

1. **Failing test first**: a test that shows the breaking change (it fails on the new version before the fix), or a characterization test that pins today's behaviour if none fails. No test is possible: say why in the report.
2. **Bump** only what the area needs, with the manager (`npm install pkg@^X`, `composer require vendor/pkg:^X -W`, `uv add`, `bundle update --conservative`); never hand-edit a lock file.
3. **Change** the code the guide names, nothing else; a deprecation you leave is listed, not silenced.
4. **Check**: the test from step 1, then lint, types, the related tests and the build (`test-loop`), and `verify` when the area changes runtime behaviour.
5. **Stop and show**: the area's diff summary, checks, and what is next. Wait for the person's OK, then propose the commit (`commit` skill; e.g. `chore(deps): upgrade laravel to 12 (routing)`).
6. Red and not fixable quickly: revert this area only, report it, ask whether to go on.

## 3. Finish

Runtime versions in `.nvmrc`, `engines`, Dockerfiles and CI move in their own area, said out loud. Run the full suite and the build once more; compare with the baseline.

## Report

```
upgrade: laravel/framework 11.31 -> 12.4 (guide: laravel.com/docs/12.x/upgrade)
area         test first               checks           commit
config       config cache test        lint ok types ok a1b2c3d
routing      route:list snapshot      12 passed        e4f5a6b
skipped      queue retry API: needs the person's choice of backoff
left         2 deprecations (listed in the PR), Node 22 -> 24 not requested
```

Never merge, push or release without the person's OK, and never upgrade two majors of one package in a single area.
