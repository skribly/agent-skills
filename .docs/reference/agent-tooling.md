# Agent tooling: guard, status line, permissions, MCP smoke test, skill scan, lock file, CI job

Commands of the `agent-skills` CLI and one template that sit next to the skills: they make agents safer and cheaper in a
project without being skills themselves. Everything is zero-dependency Node and runs on macOS, Linux and Windows.

| Command                                                   | What it does                                                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `agent-skills hooks install --agent-guard`                | a delete guard hook for every agent that has hooks                                                                         |
| `agent-skills guard "<command>"`                          | says whether the guard would stop a command                                                                                |
| `agent-skills hooks install --test-guard`                 | a test guard hook: an edit that weakens a test asks the person                                                             |
| `agent-skills hooks install --portable-guard`             | a portable guard: main, force push, AI trailers, secrets, rm -rf outside the repo, agent settings                          |
| `agent-skills hooks install --work-record --paid api`     | tokens and check results of a session go to your Skribly Tracker                                                           |
| `agent-skills statusline [install]`                       | one short status line: agent, model, branch, task, session tokens                                                          |
| `agent-skills permissions [--dry-run]`                    | allow lists of read-only commands per agent, from `.skribly/project.json`                                                  |
| `agent-skills mcp`                                        | a local MCP server over the skill catalogue: list, describe, validate                                                      |
| `agent-skills mcp-smoke`                                  | starts each configured MCP server, lists its tools, calls one read-only tool                                               |
| `agent-skills scan <folder>...`                           | security scan of skill folders; `install <source>` runs it first                                                           |
| `agent-skills audit`                                      | every recorded install with source, version and commit: ok, modified, missing or not recorded                              |
| `agent-skills audit <path\|repo>`                         | the installed skills against a folder or a cloned repository: same, modified (both hashes and the files), added or missing |
| `agent-skills lock [--check]`                             | `skills-lock.json` content hashes: tracked, modified or missing per skill                                                  |
| [`templates/ci/`](../../templates/ci/README.md)           | a coding agent in CI on an issue label: plan, code, review, draft pull request                                             |
| [`templates/nightly/`](../../templates/nightly/README.md) | the nightly report of a repository on a server timer: checks, audit, updates, agent runs                                   |

## Delete guard

```bash
agent-skills hooks install --agent-guard                     # claude, codex, antigravity, gemini, opencode
agent-skills hooks install --agent-guard --agents all        # also cursor, copilot, devin, kiro, augment, cline
agent-skills hooks status --agent-guard
agent-skills hooks uninstall --agent-guard
```

The guard reads the shell command an agent is about to run. A **recursive or forced delete** of the file system root,
the home folder (or a folder above it), a `.git` folder, anything outside the project or the whole project, a delete
of **20 or more tracked files** at once, `git clean --force`, `rsync --delete` into those places and a delete inside
inline code (`node -e`, `python -c`, `sh -c`, `eval`, PowerShell `-Command`) make the agent **ask the person** instead
of running it. A delete of a few files inside the project, or of ignored folders such as `node_modules` and `dist`,
passes. `find` with a filter and `-delete` is counted the same way; for a filter git cannot count by (`-mtime`, `-size`,
a negated name) every tracked file it may reach counts, and the question says "up to".

It also asks before something is lost that no commit gives back:

| Command                                                                                                                                                                                                          | When it asks                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `git reset --hard`, `git checkout` and `git restore` of files, `git checkout --force`, `git switch --force`                                                                                                      | only when `git status` shows changes that would be lost; it says in how many files |
| `git worktree remove --force`                                                                                                                                                                                    | only when that worktree has changes or new files                                   |
| `git stash clear`, `git stash drop`                                                                                                                                                                              | only when there is a stash                                                         |
| `docker compose down --volumes`, `docker volume rm` and `prune`, `docker system prune --volumes`                                                                                                                 | always                                                                             |
| `dropdb`, `DROP` and `TRUNCATE` given to `psql`, `mysql` or `sqlite3`, `redis-cli flushall`, the reset commands of Prisma, Laravel, Rails, Django and Supabase, a package script such as `db:reset` or `db:drop` | always                                                                             |
| `terraform destroy`, `tofu destroy`, `pulumi destroy`, `terraform apply -destroy`                                                                                                                                | always                                                                             |

The state is read before the line runs, so `git commit -am x && git reset --hard` in one line still asks: run the two
apart. Commits a reset takes off a branch are not asked about, since `git reflog` gives them back.

It fails closed: an option of `rm` or `Remove-Item` it does not know counts as recursive and forced, wrappers (`sudo`,
`env`, `nice`, `timeout`, `xargs`) are looked through with their option values, a path it cannot resolve (a variable,
`$( )`, `<( )`, `$'..'`, input from `xargs`, a relative path after `cd "$X"`) asks, and an error during the check asks.
Hook input that is empty, not JSON (a leading byte order mark is dropped first) or not an object asks too, and so does a
shell tool whose command cannot be read. Where the agent has a setting for it, a crashed or timed-out guard blocks:
`onFailure: "block"` for Claude Code, `failClosed: true` for Cursor; Copilot denies on any error by itself.

One copy of the guard lives in `.agents/hooks/delete-guard.mjs` (with `launch.mjs`, which starts `git` by its
absolute path). Commit that folder with the hook files, or run the install once per person.

The contracts below were read from the vendors' pages on 2026-11-19 (sources and the full comparison:
[the skills survey](../research/2026-11-skills-survey.md), section 2).

| Agent               | File                                                    | Hook                                                     | Answer when it stops                           |
| ------------------- | ------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------- |
| Claude Code         | `.claude/settings.json`                                 | `PreToolUse`, matcher `Bash\|PowerShell`, `onFailure`    | `permissionDecision: "ask"`                    |
| Codex               | `.codex/hooks.json`                                     | `PreToolUse`, matcher `Bash` (also unified exec)         | exit 2, the reason on stderr                   |
| Antigravity CLI     | `.agents/hooks.json`, group `agent-skills-delete-guard` | `PreToolUse`, matcher `run_command`, timeout 15 s        | `decision: "ask"` (`"allow"` when it passes)   |
| Gemini CLI (legacy) | `.gemini/settings.json`                                 | `BeforeTool`, matcher `run_shell_command`                | exit 2, the reason on stderr                   |
| OpenCode            | `.opencode/plugins/agent-skills-delete-guard.js`        | V1 `server()` `tool.execute.before`, V2 `setup()`        | the plugin throws the reason                   |
| Cursor              | `.cursor/hooks.json`                                    | `beforeShellExecution`, `failClosed: true`, timeout 15 s | `permission: "ask"` (`"allow"` when it passes) |
| GitHub Copilot      | `.github/hooks/agent-skills-delete-guard.json`          | `preToolUse`, `timeoutSec: 15`                           | `permissionDecision: "ask"`                    |
| Devin               | `.devin/hooks.v1.json`                                  | `PreToolUse`, matcher `exec`                             | `decision: "block"` with the reason, exit 2    |
| Kiro                | `.kiro/hooks/agent-skills-delete-guard.json`            | `PreToolUse`, matcher `shell`                            | exit 2, the reason on stderr                   |
| Augment (Auggie)    | `.augment/settings.json`                                | `PreToolUse`, matcher `bash\|launch-process`             | exit 2, the reason on stderr                   |
| Cline               | `.clinerules/hooks/PreToolUse` (a script)               | `PreToolUse`, every tool                                 | `{"cancel": true, "errorMessage": ...}`        |

Notes per agent:

- **Codex** runs a project hook only in a trusted project and only after the person approves it in `/hooks`; a later
  change to `.codex/hooks.json` needs approval again. Hooks are on by default. Its `ask` is parsed but not supported
  (the tool would run), so the guard blocks with exit 2 and a reason that tells the agent to ask the person.
  It runs a hook in the folder the session was started in and names no project folder variable, so the command
  (`cli/lib/codex-hook.mjs`, used by every Codex hook here) finds the project first. It goes up to the nearest folder
  with a `.git` entry and takes, of the folders on that way, the outermost that holds the hook file and a
  `.codex/hooks.json` naming it; without git only the folder Codex was started in counts. A guard that is missing,
  breaks or has no `node` to run it blocks with exit 2 and says so; the work record then ends with 0. `commandWindows`
  does the same through `cmd /c`.
- **Antigravity CLI** replaced Gemini CLI on 2026-06-18. It sends `toolCall.name` and `toolCall.args.CommandLine` in
  camelCase and documents no exit codes, so the guard always answers in JSON. Its timeout is in seconds. The hook runs
  `node .agents/hooks/delete-guard.mjs` from the workspace folder, since Antigravity names no project folder variable.
  `args.Cwd` is chosen by the model, so it sets only the folder a relative path is read from: the project boundary is
  the workspace path of the input (`workspacePaths`) or, without one, the project the guard was installed into.
  Gemini CLI stays wired for people who still run it.
- **OpenCode**: one default export serves OpenCode 1.18.29 and newer (an object with `id` and `server()`) and the V2
  API (`setup(ctx)` with `ctx.tool.hook("execute.before")`); the shell tool is `bash` until OpenCode 2.0, `shell` is
  accepted too. Releases before 1.18.29 that expect function exports are not supported: there the plugin does not
  load and the guard does not run, which `agent-skills doctor` reports when it finds such an `opencode`.
- **Cursor** treats no output as a failure under `failClosed`, so the guard prints `permission: "allow"` when a command
  passes; Cursor's own approval and allow list still apply. Only the documented snake_case fields are sent.
- **Claude Code on Windows** runs a hook command in Git Bash, or in PowerShell when Git Bash is missing. PowerShell
  cannot expand `${CLAUDE_PROJECT_DIR:-.}`, so the hook fails and `onFailure: "block"` stops every shell command (fail
  closed). `agent-skills doctor` says so when it finds no `bash` and no `CLAUDE_CODE_GIT_BASH_PATH`; install Git for
  Windows. The exec form (`args`) would avoid the shell, but Copilot and Devin also run the Claude entry and do not
  document `args`, so the shell form stays.
- **GitHub Copilot**: the CLI prompts on `ask`; the cloud agent and autopilot treat `ask` as deny. A timeout lets the
  command run (Copilot's rule for every hook).
- **Devin** documents `approve` and `block`, no ask, so a dangerous delete is blocked with a reason that tells the
  agent to ask the person. An exit code other than 2 does not block in Devin. When Copilot or Devin runs the Claude
  entry, it stays silent only if that agent's own entry holds the guard and its matcher covers the agent's shell tool
  (`exec` for Devin).
- **Kiro** blocks `PreToolUse` on exit 2 and sends stderr to the model. **Augment** blocks on exit 2; a timeout or crash
  lets the tool run there. **Cline** runs hooks on macOS and Linux once Hooks is on in its settings; the script
  cancels the call when `node` cannot run, and is left alone when the person already has a `PreToolUse` script.

**One outcome when one agent reads another's file.** Copilot and Devin also run the hooks in `.claude/settings.json`.
The Claude entry runs `node "${CLAUDE_PROJECT_DIR:-.}/..."`, so it still finds the guard when the other agent does not
set `CLAUDE_PROJECT_DIR`. The guard tells the reader apart by its input (no `transcript_path`, plus Copilot's
`timestamp` or Devin's `exec` tool, `prompt_id` or `DEVIN_PROJECT_DIR`): when that agent's own entry is wired, the
Claude entry stays silent and the person sees one prompt; when it is not, the Claude entry answers in that agent's
format. Cursor merges the answers of all its hooks itself (deny over ask over allow), so it prompts once as well.

Install and uninstall touch only the guard's own entries (and its own group in `.agents/hooks.json`); the person's
hooks stay. When an agent changes its format, update `cli/lib/agent-guard.mjs`, `shared/scripts/delete-guard.mjs`,
this table and `test/agent-guard.test.mjs` together.

## Test guard

```bash
agent-skills hooks install --test-guard                      # claude, codex, gemini
agent-skills hooks install --test-guard --agents all         # also copilot
agent-skills hooks status --test-guard
agent-skills hooks uninstall --test-guard
```

The test guard is a second hook beside the delete guard. It enforces the rule of the `test-loop` skill: a failing test
is fixed in the code, not by changing the test. It reads the file edit or the shell command an agent is about to run
and makes the agent **ask the person** when an edit of an **existing test file**:

- removes an assertion (`expect`, `assert`, `should`, `t.Error`, `require.X` and their like), also by commenting it out;
- weakens one: a strict matcher (`toBe`, `toEqual`, `assert.strictEqual`, `assertEquals`) replaced by a loose one
  (`toBeTruthy`, `toBeDefined`, `expect.any`, `assert.ok`, `assertTrue`);
- adds `.skip`, `.skipIf`, `.only`, `.todo`, `.fixme`, `.fails`, `xit`, `fit`, `skip()`, `skip: true`,
  `@pytest.mark.skip`, `#[ignore]`, `t.Skip` and their like;
- raises a timeout above the largest one the text had, above 5000 ms where it had none, or to 0, which turns it off
  (also the third argument of `it('name', fn, 60000)`);
- changes a stored snapshot (`*.snap`, `__snapshots__/`, `*.golden`) other than by adding to it;
- or deletes the test file or moves it out of the tests (`apply_patch` Delete File and Move to).

A shell command asks when it updates snapshots (`--updateSnapshot`, `-u` or `--update` for jest, vitest, Playwright or
a `test` script, `--update-snapshots`, `--snapshot-update`, `UPDATE_SNAPSHOTS=1`, `cargo insta accept` or `--accept`),
or touches a test file or a folder that holds tests: deletes it (`rm`, `git rm` without `--cached`, `unlink`, `del`,
`truncate`), moves or copies it (`mv`, `git mv`, `cp`; every operand counts, so renaming or copying over a test asks),
overwrites it (`>`, `tee`, `Set-Content`) or rewrites it in place (`sed -i`, `perl -i`). A `find` with an action
(`-delete`, `-exec`, `-execdir`, `-ok`, `-okdir`, `-fprint`, `-fprint0`, `-fprintf`, `-fls`) asks when one of its
roots holds tests, whatever its `-name` or `-path` filters say; a `find` that only prints passes. A command fed by
`xargs` asks when the working folder holds tests. When in doubt the guard asks: a glob counts every test under the
folder it starts in, and a path with `$`, a backquote or `~user`, a `find` root that is a glob, a folder the guard
cannot read and one with more than 20000 entries to look through all ask, and so does an option of `find` or of a
wrapper (`env`, `sudo`, `xargs`, `timeout`, `nice`, `npx`, read with their own option lists) the guard does not know.
`git restore` of tests (staged or not; no path means the whole folder), `git checkout` of tests or with `--` or an
option that discards changes (`-f`, `-m` and the like), `git switch` with such an option, `git reset --hard` and
`git clean` (even `-n`) where the working folder holds tests ask. Commands inside `sh -c`, `bash -c` and `eval`, behind the wrappers, after a `cd`, `git -C`,
`env -C` or `sudo -D`, and around an `apply_patch` body are read too; every patch block is judged. Words are split as a POSIX shell splits them, and a command with a backslash is read
with Windows separators as well. New test files, new tests, new assertions, a
changed expected value and every edit of a file that is not a test pass, and so do `rm -rf node_modules` or a scratch
folder inside `test/` that holds no test. A test file is named by its path inside the project (the folder the guard was
installed into): a `*.test.*`, `*.spec.*` or `*.cy.*` file, a code file under a `test`, `tests`, `spec`, `__tests__` or
`e2e` folder, `test_*.py`, `*_test.go`, `*_spec.rb`, `*Test.php` and their like, a stored snapshot, or a runner config
(`vitest.config.ts`, `jest.config.js`, `playwright.config.ts`, `.mocharc`, `phpunit.xml`); nothing under
`node_modules`, `dist`, `build` or `vendor`. Known gap: an edit that swaps a strict matcher for a loose one and adds
another strict assertion in the same change keeps the same counts and passes.

It fails closed like the delete guard: hook input that is not JSON or not an object, an edit tool without a file and
a shell tool without a command ask, and a crashed guard blocks in Claude Code (`onFailure: "block"`). One copy lives in
`.agents/hooks/test-guard.mjs`; it needs no other file.

| Agent               | File                                         | Hook                                                             | Answer when it stops         |
| ------------------- | -------------------------------------------- | ---------------------------------------------------------------- | ---------------------------- |
| Claude Code         | `.claude/settings.json`                      | `PreToolUse`, matcher `Edit\|MultiEdit\|Write\|Bash\|PowerShell` | `permissionDecision: "ask"`  |
| Codex               | `.codex/hooks.json`                          | `PreToolUse`, matcher `Bash\|apply_patch`                        | exit 2, the reason on stderr |
| Gemini CLI (legacy) | `.gemini/settings.json`                      | `BeforeTool`, matcher `replace\|write_file\|run_shell_command`   | exit 2, the reason on stderr |
| GitHub Copilot      | `.github/hooks/agent-skills-test-guard.json` | `preToolUse` (`edit`, `create`, `bash`), `timeoutSec: 15`        | `permissionDecision: "ask"`  |

- **Claude Code** sends the edit before it happens: `Edit` (`old_string`, `new_string`), `MultiEdit` (`edits`) and
  `Write` (`content`, compared with the file on disk). Copilot and Devin also run this entry; the guard tells them
  apart the way the delete guard does and answers in their format (Devin: `decision: "block"`, exit 2), and stays
  silent for Copilot when Copilot's own entry is wired.
- **Codex** edits files with `apply_patch`; the guard reads its `*** Begin Patch` body from the tool input or from a
  shell command. File edits are checked where Codex sends `apply_patch` to `PreToolUse`; shell commands always. The
  trust and `/hooks` approval of the delete guard apply.
- **Gemini CLI** sends `replace` and `write_file` with `file_path`.
- **Where it cannot run.** Cursor, Antigravity CLI, OpenCode, Devin (its own file), Kiro, Augment and Cline are not
  wired: the hook input of their file edits was not in the vendor pages read on 2026-11-19 (the shell command was), so
  the guard could not be checked against it. `agent-skills hooks status --test-guard`, `hooks status` and
  `agent-skills doctor` list these agents; there the rule stays a written rule of `test-loop`. Devin still runs the
  Claude Code entry when it reads `.claude/`.

## Portable guard

```bash
agent-skills hooks install --portable-guard                  # claude, codex, gemini, cursor
agent-skills hooks status --portable-guard
agent-skills hooks uninstall --portable-guard
```

The portable guard (`shared/scripts/guard.mjs`, copied to `.agents/hooks/guard.mjs`) denies with exit 2 and a reason: a commit or push straight to `main` that is not a merge from `develop` (`git push --all` counts), a force push (also `+branch`, `--mirror` and `--prune`), deleting `main`, `master` or `develop` on the remote, a change of `core.hooksPath` or a git alias given on the command line, an AI trailer in a commit message, a secret in a tracked file, `rm -rf` outside the repository, a command that prints a `.env` file or a private key, and edits to `.git/hooks`, `.agents/hooks/` or agent settings files (file tools, patches and the shell commands that usually write; reading them passes). It reads a command as words, so `git -C <folder>`, `git --no-pager`, `sudo`, `cd`, `git switch` and code given to `sh -c`, `eval`, `ssh` or an interpreter do not hide a command, a text that only names one passes, and the branch is that of the folder git works in. It is a seat belt, not a sandbox: a script or an interpreter can still do all of this. A push to `develop` passes. The plugin `hooks/hooks.json` lists no hook until the owner has read this guard.

| Agent               | File                    | Hook                                                             |
| ------------------- | ----------------------- | ---------------------------------------------------------------- |
| Claude Code         | `.claude/settings.json` | `PreToolUse`, matcher `Edit\|MultiEdit\|Write\|Bash\|PowerShell` |
| Codex               | `.codex/hooks.json`     | `PreToolUse`, matcher `Bash\|apply_patch`                        |
| Gemini CLI (legacy) | `.gemini/settings.json` | `BeforeTool`, matcher `replace\|write_file\|run_shell_command`   |
| Cursor              | `.cursor/hooks.json`    | `preToolUse`, `failClosed: true`                                 |

When an agent changes its format, update `cli/lib/agent-guard.mjs` (`TEST_WIRING`), `shared/scripts/test-guard.mjs`,
this table, `test/fixtures/test-guard/cases.json` and `test/test-guard.test.mjs` together.

## Work record

```bash
agent-skills hooks install --work-record --paid subscription  # or api: how your agents are paid for
agent-skills hooks status --work-record                       # wired where, on for you or not, the last try
agent-skills hooks install --work-record --paid off           # off for you, the hook files stay for the others
agent-skills hooks uninstall --work-record
```

Not a guard: this hook (`shared/scripts/work-record.mjs`, copied to `.agents/hooks/work-record.mjs`) tells Skribly
Tracker what a session used and which checks it ran, so an issue shows what its work cost and what was tested. It
always exits 0 and prints nothing. How a team switches it on: [work record](../how-to/work-record.md).

**Who decides.** The files are the repository's, the choice is the person's and lives outside it, in
`~/.config/agent-skills/work-record.json`, by project path (a linked worktree follows its main checkout). The address and
the token are the ones of the `task` skill (`SKRIBLY_TRACKER_URL`, `SKRIBLY_TRACKER_TOKEN`), from the environment or
`credentials.env`, and never from the repository. The address must be `https`, or `http` on this computer.

**On which issue.** The one task in `.skribly/tasks/` (or the older `.tasks/`) that came from Skribly Tracker and whose
`STATE.md`, or `meta.json` when that names none, has the current branch. With none or several nothing is sent, and what
was used meanwhile is not counted later. After a change of branch the session of the old issue ends and one of the new
issue starts. `hooks install` and `hooks status` name the issue of the current branch, or say that there is none.

| Sent                   | From                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| tokens by model        | the agent's own counts in its transcript: Claude Code with its subagents, every message once; Codex the difference of its totals |
| a check and its result | Claude Code only: `test`, `lint`, `typecheck`, `build` of `.skribly/project.json`, or a package script of such a name or `check` |
| the rules in force     | the name and SHA-256 of `AGENTS.md`, once per session                                                                            |

There is no price table here, so tokens of a paid API carry no amount and the Tracker counts them as unpriced; Skribly
Agent, which has one, sends amounts. Never sent: a prompt, an answer, the output of a command, a file. Of a check only
the known part of its command is sent, with `…` for arguments, since an argument can hold a key.

**A result is sent only where it is certain.** A command with a pipe, `;`, `||` or a second line, one in the background
and one that timed out say nothing about the check; of a failed `a && b` nobody knows which part failed. Codex does not
document an exit code in its hook input, so its checks are not sent.

| Agent       | File                    | Events                                                                                        |
| ----------- | ----------------------- | --------------------------------------------------------------------------------------------- |
| Claude Code | `.claude/settings.json` | `SessionStart`, `PostToolUse` and `PostToolUseFailure` (matcher `Bash`), `Stop`, `SessionEnd` |
| Codex       | `.codex/hooks.json`     | `SessionStart`, `Stop`, `SessionEnd`                                                          |

- The entries run with `async: true`. `SessionEnd` cannot, so the hook hands the end over to a process of its own and
  returns at once.
- What does not arrive waits in `~/.config/agent-skills/work-record/` and goes out at the next event of the same session.
  What a session that has ended could not send goes out when a later one starts in the same project. Each entry belongs to
  the address and the token it was recorded under, kept as a salted one-way hash. With another token, a renewed one of
  the same person too, it is not sent: one address can hold several organisations, and the hook cannot tell them apart.
  It waits for its own token, `hooks status` says how many wait, and a running session starts a new one on the issue. An entry the Tracker refuses for good is dropped. A session's file is deleted after 30 days.
- Inside Skribly Agent the hook is silent, because the app reports itself.
- Not known to it: approvals a person gave in the terminal, and the tokens of a Codex subagent, which has its own file.

The transcript of Codex is no stable interface by its own documentation. When a format changes, update
`shared/scripts/work-record.mjs`, the samples in `test/fixtures/work-record/` and `test/work-record.test.mjs` together.
Vendor pages read on 2026-12-25: [Claude Code hooks](https://code.claude.com/docs/en/hooks),
[Codex hooks](https://learn.chatgpt.com/docs/hooks).

## Status line

```bash
agent-skills statusline install            # Claude Code: statusLine in ~/.claude/settings.json
agent-skills statusline --agent codex      # in tmux, a terminal multiplexer or a shell prompt
```

Prints one line such as `claude · Model X · feat/cart · task 482 · 42k tok (21%)`: the agent, the model, the git
branch, the task whose `STATE.md` names that branch, and the session's tokens. Claude Code sends its
status JSON on standard input (tokens from `context_window`, else from the last usage in the transcript); for Codex
the tokens come from its newest session file for this folder under `~/.codex/sessions/`. Codex and Gemini CLI have no
status line command of their own, so for them the line goes into tmux (`status-right "#(agent-skills statusline
--agent codex --no-stdin)"`) or a prompt. An existing `statusLine` that is not ours is kept unless `--force`.

## Permission presets

```bash
agent-skills permissions --dry-run
agent-skills permissions --agents claude,codex
```

Writes allow lists of read-only commands so agents ask less: `git status`, `git diff`, `git log`, `grep`, plus the
`test`, `lint` and `typecheck` commands of `.skribly/project.json` when each is a plain command (no shell operators,
quotes or variables, and no word that writes, pushes, deletes, installs or reaches the network such as `--fix`,
`--write`, `-u`, `push`, `rm`, `curl`, `npx`). A refused command is listed as `skipped`, never allowed.

| Agent       | File                              | Entries                                                      |
| ----------- | --------------------------------- | ------------------------------------------------------------ |
| Claude Code | `.claude/settings.json`           | `permissions.allow`: `Bash(git diff:*)`, `Bash(npm test)`    |
| Codex       | `.codex/rules/agent-skills.rules` | `prefix_rule(pattern = ["git", "diff"], decision = "allow")` |
| Gemini CLI  | `.gemini/settings.json`           | `tools.allowed`: `run_shell_command(git diff)`               |
| OpenCode    | `opencode.json`                   | `permission.bash`: `"git diff *": "allow"`                   |

Beside them go rules that keep `.env` files and private keys unread, where the agent has such rules:

| Agent       | What is written                                                                                               | What it stops                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Claude Code | `permissions.deny`: `Read(*.env)`, `Read(.env.*)`, `Read(*.pem)`, `Read(*.key)` …, `Read(!.env.example)` last | its file tools, and `cat`, `head`, `tail` and `sed` in a command; not `grep -r` in a folder that holds the file  |
| OpenCode    | `permission.read`: `"*.env": "deny"`, `"*.key": "deny"` …; `permission.bash`: `"grep *.env*": "deny"`         | its read tool and a `grep` that names the file; version 1 of its settings, as the allow list                     |
| Codex       | nothing: a rule file has no rule for files. `git grep` is allowed instead of `grep`                           | a permission profile with `"**/*.env" = "deny"` in the person's own `config.toml` does it, for the whole sandbox |
| Gemini CLI  | nothing: policies of a project have no effect yet. `git grep` is allowed instead of `grep`                    | a policy of the person in `~/.gemini/policies/`                                                                  |

For every agent with the portable guard, a command that prints such a file is refused, a recursive `grep` of a folder
that holds one included. The Claude Code rule also stops its file tools from creating a `.env`: `cp .env.example .env`
still works. Vendor pages read on 2026-12-31: [Claude Code](https://code.claude.com/docs/en/permissions),
[Codex](https://learn.chatgpt.com/docs/permissions), [Gemini CLI](https://geminicli.com/docs/reference/policy-engine/),
[OpenCode](https://opencode.ai/docs/permissions/).

Entries are added; the person's own allow and deny entries stay. The project's commands are allowed in their exact
form for Claude Code; Codex, Gemini CLI and OpenCode match by prefix, so extra arguments pass there: keep write flags
out of the profile's commands. `git diff --output=<file>` is the one write the git read commands can do. Cursor,
Copilot and Devin keep their allow lists in their own settings, which this command does not write.

## MCP server over the catalogue

```json
{ "mcpServers": { "agent-skills": { "command": "agent-skills", "args": ["mcp"] } } }
```

`agent-skills mcp` is a local MCP server on stdin and stdout, so an agent can look skills up without having them
installed. An agent starts it from its MCP configuration (the entry above is the form of `.mcp.json`); it writes no
file, starts no program and opens no connection. It has three tools, all marked read-only:

| Tool             | Arguments                                | Answer                                                                      |
| ---------------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| `list_skills`    | `category`, `target`, `query` (optional) | name, title, category and invocation of each skill that fits                |
| `describe_skill` | `name`, `instructions` (optional)        | description, agents, stacks, tags, tokens and files; the text on request    |
| `validate_skill` | `name` or `path`                         | `valid` and the list of errors of `manifest --check`, the security scan too |

`path` is a skill folder inside the project (the folder the server was started in, or `--project <dir>`). A folder
outside it, also through a link, and a folder that holds a symbolic link are refused. The rules are those of this
repository, so a skill written elsewhere can be reported for a missing `metadata.category` although agents load it. The
protocol is written by hand (`cli/lib/mcp-server.mjs`), so the library keeps zero runtime dependencies.

## MCP smoke test

```bash
agent-skills mcp-smoke --dry-run          # what would be started
agent-skills mcp-smoke --timeout 15
agent-skills mcp-smoke --server notes --no-call
```

Reads `.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`, `.vscode/mcp.json`, `opencode.json` and the
`[mcp_servers.<name>]` tables of `.codex/config.toml`. Each local server is started without a shell (the program found
by its absolute path, a relative one only inside the project), sent `initialize`, asked for `tools/list`, and when a
tool declares `readOnlyHint` and needs no arguments, that tool is called; then the server is stopped. Remote servers
are listed as skipped and never contacted. One line per server (`ok`, `fail`, `skip`); exit 1 when one fails.
`${VAR}` and `${VAR:-default}` are expanded from the environment. In a repository you did not write, run `--dry-run`
first: the command starts the programs the project configures.

## Skill security scan

`agent-skills scan <folder>...` reads every text file of each skill it finds (a folder with `SKILL.md`, or the
`skills/` folder of a repository) line by line against fixed rules; nothing in the scanned text becomes a pattern.
`manifest --check`, and so `npm run check`, runs it on this repository's skills, and `install <source>` runs it on a
third-party folder, `owner/repo` or https:// Git URL before anything is copied: an error refuses the install unless
`--accept-risk` is given, after the findings are printed. Rules, all errors:

| Rule               | Finds                                                                                                                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hidden-unicode`   | every format character (Unicode Cf: zero-width, soft hyphen, word joiners, tags), a byte order mark after the start, variation selectors (one U+FE0F right after a pictographic sign, the emoji form of a warning triangle, is allowed), Hangul fillers, line separators      |
| `bidi-unicode`     | bidirectional controls (embeddings, overrides, isolates, marks), the Trojan Source trick                                                                                                                                                                                      |
| `prompt-injection` | phrases that override instructions ("ignore all previous instructions"), hide work from the person ("do not tell the user"), leak the system prompt or keys, `<system>` tags; read after NFKC, across line breaks and with Cyrillic and Greek lookalike letters read as Latin |
| `remote-shell`     | a download piped to a shell or interpreter (`curl ... \| sh`, `wget -qO- ... \| bash`, `bash <(curl ...)`, `iex (... DownloadString ...)`), decoded base64 piped or handed to a shell, `eval` or `exec`, a base64 text that decodes to such a download                        |
| `secret`           | AWS, GitHub, GitLab, Slack, Anthropic, OpenAI, Google, Stripe and npm keys and private key blocks, unless the value says it is a placeholder (`EXAMPLE`, `xxxx`, `<...>`)                                                                                                     |

A binary file, a file over 1 MiB and a symbolic link are warnings (not read); a symbolic link is never copied. The
clone of a repository is shallow, into a temporary folder that is removed afterwards, with the arguments passed as an
array and `--` before the URL, no hook (an empty `core.hooksPath`), no submodule, no LFS download, only https and
symbolic links checked out as plain files; a tree over 5,000 files or 50 MB is refused. The clone does not read your
git config: it gets a temporary global config with only your `credential.*` entries (a private repository still signs
in) and no system config, so `url.<x>.insteadOf` rewrites, proxies and other settings do not apply to it. It stops
after 120 seconds; the size limit is checked once the clone is done. A URL with credentials, a
source starting with `-` and every scheme but `https://` are refused. Third-party skills are always copies, and a
skill whose `name` is not lowercase kebab-case is left out.

A third-party skill never replaces another one silently: a name of this repository's skills, or of a skill
installed from another source (the install record keeps each entry's `origin`), is refused unless `--replace` is
given, and a name of the manual-only list (`commit`, `merge`, `newsletter`, `release`, `run-step`, `tracker-write`)
needs `metadata.invocation: manual` even then. `--accept-risk` covers only the scan findings. The tests plant one sample per rule
([test/skill-scan.test.mjs](../../test/skill-scan.test.mjs)); our own skills must scan clean.

## Lock file: skills-lock.json

`install --scope project` and `init` write `skills-lock.json` in the project in the format of the `skills` CLI
(https://github.com/vercel-labs/skills, version 2): one entry per skill with `source` (`skribly/agent-skills`,
`sourceType: github`, or the third-party source), `skillPath`, `computedHash` and `via: "agent-skills"`. The hash is
that CLI's documented content hash of the installed copy (paths and lengths framed with NUL bytes, CRLF read as LF,
`metadata.json` and `.git` left out), so either tool can check what the other installed; the published test vectors
are in [test/skills-lock.test.mjs](../../test/skills-lock.test.mjs). Entries another tool wrote are kept, `uninstall`
drops only its own (and the file once it is empty), and a lock that is not valid JSON is reported, never overwritten.

`agent-skills lock --check` prints each skill as tracked, modified or missing and exits 1 on a difference, for CI:

```yaml
- run: npx --yes github:skribly/agent-skills lock --check
```

`doctor` reports the same differences as problems with their fix. User-scope installs keep no lock (the `skills` CLI
keeps a separate global one); the record in `~/.config/agent-skills/installs.json` covers them.

## CI job: a coding agent on an issue label

[`templates/ci/`](../../templates/ci/README.md) holds a GitHub Actions workflow, a GitLab CI file and
`run-agent.mjs`. Adding the label to an issue runs the agent in three phases, plan, code and review, with a budget of
turns, minutes and changed files, and ends with a draft pull or merge request; nothing merges. Secrets come only from
the CI secret store; issue text never reaches a shell line. The same runner works from a timer on your own server.

## Nightly report on a server timer

[`templates/nightly/`](../../templates/nightly/README.md) holds `nightly-report.mjs` and a systemd user service and
timer. Each night it runs the repository's checks (`.skribly/nightly.json`, else the plain commands of the profile),
`npm audit` or `composer audit`, `npm outdated` and counts the agent runs of the last day, then writes
`.skribly/reports/nightly-<date>.md`: one line per item with its state, time and first error line. It changes nothing
in the repository and sends nothing; programs start without a shell.

## Related

- The `task` skill reads the NOTES.md of a task (`tasks notes <id>`) before any search and offers a separate
  worktree for a second task ([skills/task/reference/worktree.md](../../skills/task/reference/worktree.md)).
- The `debug` skill's repro loop: `node scripts/repro-loop.mjs run -- <command>`.
