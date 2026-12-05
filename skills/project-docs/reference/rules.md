# Rules from the code

Read when the user asks to generate, propose or refresh AGENTS.md rules from the repository.

1. `node scripts/rules.mjs` (path relative to the skill; `--json` for a machine-readable list) prints candidate rules,
   each with `from:` the files it was derived from:
   - `command`: install, test, lint, typecheck, format, build and check commands (package.json, composer.json, Makefile);
   - `naming`: the file-name case style of a top folder when 80% of at least 6 names share it;
   - `tests`: whether tests sit beside the code or in a test folder;
   - `generated`: generated folders and files marked "@generated" or "DO NOT EDIT" (never edit by hand);
   - `commits`: Conventional Commits when 80% of the last 50 subjects follow it.
2. Standard before habit: where AGENTS.md, CONTRIBUTING.md or `.skribly/project.json` already state a file-name case,
   a test placement or a commit style, each such rule carries `standard: agrees` or `standard: breaks` with the line
   it came from, and code that breaks the standard without a strong habit shows as kind `standard`. Never write a
   habit that breaks the standard as a rule: show the user both (the habit with its files, the standard with its line)
   and let them choose; the losing side becomes a task (fix the code) or a change to the standard, never a silent copy.
3. Keep a rule only when it holds for almost every task and no tool already enforces it (a formatter's style is not a
   rule). Read one or two of the cited files before you keep it. Add nothing the script did not find evidence for.
4. Merge into the existing `## Rules` and `## Commands` of AGENTS.md (pattern: [agents-md.md](agents-md.md)). Never drop
   or rewrite a rule the team wrote; when the code contradicts one, keep the written rule and list the conflict for the
   user instead.
5. The draft goes out as a pull request, never straight to a branch: create a new branch (`docs/agents-rules`), commit
   through the `commit` skill, and only after the user's OK push it and open a pull request into the base branch.
   Its description lists every new rule with its `from:` files, so a reviewer can check each one.
