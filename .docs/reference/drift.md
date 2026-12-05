# Drift check

`agent-skills drift` answers one question: do the rules in `AGENTS.md` still describe the repository? A rule that
names a command or a folder that is gone misleads every agent that reads it, so the check reports it and the rule or
the code is fixed.

```sh
agent-skills drift
agent-skills drift --project ~/code/shop --files AGENTS.md,CONTRIBUTING.md
agent-skills drift --json
```

## What it checks

Only inline code is read (fenced blocks are examples):

- `npm run <script>`, also with pnpm, yarn or bun, and `npm test` or `npm start`: package.json must define the script.
  Without a package.json no script is checked.
- A path: a token with a slash, or a file name with a known extension (`json`, `md`, `mjs`, `js`, `ts`, `yml`, `toml`,
  `sh`, `php`, `py` and a few more). It must exist from the project root, or below some folder of the repository (git's
  list of tracked and untracked, not ignored files), so `evals/evals.json` under a skill folder, a bare `SKILL.md` or a
  folder name alone such as `reference/` pass, and so does a class path without its extension (`tests/TestCase` for `tests/TestCase.php`). Only a name no file carries is reported.
- A path with a placeholder (`skills/<name>/`, `cli/*.mjs`, `{a,b}`) is checked up to the last folder before it.

## What it skips

- URLs, flags, `~` and absolute paths, and paths with `..`.
- A path with a generated folder in it, at any depth (`node_modules`, `dist`, `build`, `out`, `coverage`, `.next`, `.cache`, `tmp`) and the plain
  entries of `.gitignore`.
- A paragraph or list item that names another repository as `owner/repo` (the master plan of the ecosystem lives
  elsewhere), unless `owner/repo` exists as a folder.
- A line that says "generated" (an output that may not be committed), a path that starts with the folder of a sibling
  repository (`../<name>/.git` exists), a token with a parenthesis (`(app)/`, a Next.js route group), and a command with
  `cd`, `-w`, `--workspace` or `--prefix`, which runs in another package (its script is not checked).
- Everything in the `ignore` list of `.skribly/drift.json`: a path equal to an entry, or under an entry that ends
  with `/`.

```json
{ "ignore": [".docs/plan/", "docs/generated.md"] }
```

## Output and exit code

One line per finding, `file:line` first, then a summary line with the counts:

```text
AGENTS.md:12 the path src/old-name/ does not exist
AGENTS.md:15 package.json defines no script "lint"
2 finding(s) in 1 file(s); 31 path(s) and 6 script(s) checked.
```

The exit code is 1 when there is a finding or when a file named with `--files` does not exist, so CI can run it.
`--json` prints `files`, `missing`, `checked` and `findings` (`file`, `line`, `kind`, `value`) in English. `--lang pl`
or `AGENT_SKILLS_LANG=pl` prints the lines in Polish ([CLI language](cli-language.md)).
