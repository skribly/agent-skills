# The nightly report of a repository

One script per repository collects the night's checks into a short Markdown report: the tests, lint, types and build,
the dependency audit, the outdated packages and the agent runs of the last day. It runs on a timer on your own server,
so it uses no CI minutes, and it never changes the repository: no install, no fix, no commit, no push.

```
# Nightly report: shop, 2026-11-20

1 failing · at a1b2c3d feat(cart): discount row

| Item          | State | Time | Detail                                        |
| ------------- | ----- | ---: | --------------------------------------------- |
| test          | FAIL  | 41 s | ✖ cart total rounds half up (test/cart.test)  |
| lint          | ok    |  6 s |                                               |
| audit (npm)   | ok    |  3 s | critical 0, high 0, moderate 0, low 0         |
| updates (npm) | warn  |  2 s | 7 outdated, 1 major                           |
| agent runs    | ok    |      | 2 agent branch(es) updated, 4 report file(s)  |
```

## Files

- `nightly-report.mjs`: the script, zero dependencies, Node 20 or newer and git. Copy it to `.skribly/nightly-report.mjs`.
- `nightly-report.service` and `nightly-report.timer`: a systemd user service and timer (03:30 every night).

## What it runs

- **Checks**: `.skribly/nightly.json` when it exists, for example
  `{"checks": [{"name": "test", "run": ["npm", "test"]}, {"name": "e2e", "run": ["npm", "run", "test:e2e"]}]}`;
  otherwise the `test`, `lint`, `typecheck` and `build` commands of `.skribly/project.json` (written by
  `agent-skills init`) when they are plain words. A command with shell syntax (`&&`, pipes, quotes) is skipped and
  named in the report: put it in `nightly.json` as an argument array. Each check has a timeout (`--timeout`, default
  15 minutes).
- **Audit**: `npm audit --omit=dev` with a `package-lock.json`, `composer audit` with a `composer.lock`. Critical or high
  findings fail the item.
- **Updates**: `npm outdated`, counted and split into major and the rest; the `deps-update` skill does the upgrade.
- **Agent runs**: `agent/*` branches updated since `--since` (default 24 hours) and files in `.agent-ci/out/` (the CI
  template of `templates/ci/`).

Programs start with an argument array, never through a shell; from each output only one short line reaches the report.

## Setup on a server

1. Clone the repository on the server (a read-only deploy key is enough) and install its dependencies once.
2. Copy the script to `.skribly/nightly-report.mjs` (commit it, or keep it local), and run it once by hand:
   `node .skribly/nightly-report.mjs`. The report lands in `.skribly/reports/nightly-<date>.md` (add `.skribly/reports/`
   to `.gitignore`) and on standard output.
3. Copy the two unit files to `~/.config/systemd/user/`, replace `REPOSITORY` with the folder name, then enable the
   timer for your user with `systemctl --user enable --now nightly-report.timer` (and `loginctl enable-linger` once,
   so it runs without a login). Cron works too: `30 3 * * * cd ~/repos/shop && node .skribly/nightly-report.mjs`.
4. Where the report goes next is yours: read the file, or send standard output to your own notifier. The script sends
   nothing itself.

`--strict` makes the exit code 1 when an item failed, for a notifier that alerts on a failed unit. `--json` prints the
same data for another tool.
