---
name: verify
description: Proves a change works in the running application, not only in unit tests - starts the project the way it really runs (its own dev or Docker command from the profile), waits until it answers, exercises the changed path with a smoke request or a headless browser, runs lint, types and the related tests, and reports pass or fail per step in a few lines. Never opens a visible browser and never starts a second copy of an app that already runs. Use for "/verify", "$verify", "does it actually work", "smoke test this", "run the checks".
license: MIT
compatibility: Requires git; uses the project's own run, lint and test commands.
metadata:
  title: Verify a change in the running app
  category: quality
  tags: verify, smoke, run, check
  version: 0.4.0
---

# Verify

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. **Is it already running?** `node scripts/running.mjs` (path relative to this file) reads the framework's own signals (Next.js `.next/dev/lock` with PID and URL, Rails `tmp/pids/server.pid`); then the profile's dev port and `docker compose ps`. If the app runs (in Docker or a dev server the user started), use it; never start a second copy or a new port.
2. **Start only if nothing runs**, with the profile's `dev` command in the background, and wait until the port answers (cap: 90 s). Note what you started so you stop exactly that at the end.
3. **Exercise the change**: an API change gets a `curl` of the changed route with the expected status and one field of the body; a UI change gets a headless browser visit of the changed page (no visible window) with a check of the element that changed, at 390 and 1440 px.
4. **Static checks**: the profile's `lint` and `typecheck`, then only the tests related to the changed files (the `test-loop` skill finds them). Ask the running server before a full build: Next.js 16+ answers `get_compilation_issues` at `/_next/mcp` (the `next-devtools` MCP server), and `running.mjs --log` shows the browser errors the dev server forwards to its log.
5. **Stop** what you started in step 2, by its process id, never by name.

## Output

```
running: docker (localhost:3000), not started by me
smoke:   GET /api/cart -> 200, items[0].total = 120   ok
ui:      /cart at 390 and 1440 px, discount row shown  ok
lint ok · types ok · tests 12 passed
Verdict: works
```

Verdict is `works`, `fails: <step>` or `cannot verify: <what is missing>`. A failure shows the shortest useful excerpt (the error line and its cause), never a full log.
