---
name: framework-guide
description: Writes framework code against the version the project has installed, not the one in the model's memory - reads the installed version and its docs (the AGENTS.md docs index, node_modules or vendor), confirms each API in the installed package before using it, and checks the common errors of that major version (Next.js, React, Vue, Angular, Express, Tailwind, Laravel, Django, Pydantic, SQLAlchemy, Rails, Spring Boot, .NET, Flutter, Kubernetes manifests). Use for "/framework-guide", "$framework-guide", "which API does our version have", "is this the right API for our Next.js", "you used an old API", "check against the installed version". Not for moving to a new version (upgrade).
license: MIT
compatibility: Reads the project's lock files, node_modules or vendor folder; network only for the vendor's versioned docs.
metadata:
  title: Framework code for the installed version
  category: quality
  tags: framework, version, docs, api
  version: 0.4.0
---

# Framework guide

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. **Version**: the `AGENTS.md` block between `BEGIN:agent-skills-docs-index` and its END marker names each framework, its installed version and its docs (`agent-skills init` writes it). No block: read the lock file (`package-lock.json`, `composer.lock`, `uv.lock`, `poetry.lock`, `Gemfile.lock`, `go.mod`, `pom.xml` or `gradle.lockfile`, `*.csproj` or `packages.lock.json`, `pubspec.lock`; for Kubernetes `kubectl version`), never the range in the manifest.
2. **Docs of that version**: the docs that ship in the package first (`node_modules/next/dist/docs/`, a package's `docs/` or `llms.txt`), then the vendor's docs for that major. Read only the page the task needs.
3. **Confirm each API** before you write it: grep the installed package for the symbol (`node_modules/<pkg>/dist/*.d.ts`, `vendor/<vendor>/<pkg>/src`, `python -m pydoc <module>.<name>`, `go doc <pkg>.<Name>`). Not found: it is not in this version; do not invent a shim.
4. **Common errors**: open only the file of the framework at hand, `reference/<framework>.md` (nextjs, react, vue, angular, express, hono, astro, electron, tailwind, pg-boss, postgres, laravel, php, django, pydantic, sqlalchemy, rails, spring, dotnet, flutter, kubernetes), and apply the rules for the installed version (each line: id, severity, versions, rule, fix, source; generated from the `rules/` dictionary).
5. **Check**: the profile's `typecheck` and `lint`, then the related tests. An unknown import or a deprecation warning sends you back to step 3, not to a guess.

## Output

```
next 16.0.3 (installed): params awaited in app/blog/[slug]/page.tsx, proxy.ts not middleware.ts
checked: cookies() -> node_modules/next/dist/server/request/cookies.d.ts (async)
rules: nextjs/async-request-apis, nextjs/proxy-file · typecheck ok · lint ok
```

A framework without a reference file still gets steps 1 to 3 and 5. Found a repeated mistake: suggest the `learn` skill to record it as a lesson for this project.
