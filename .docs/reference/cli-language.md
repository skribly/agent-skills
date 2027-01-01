# Command line language

The command line speaks English by default and Polish when asked:

```sh
agent-skills init --lang pl
AGENT_SKILLS_LANG=pl agent-skills init
```

The system `LANG` is not read on purpose, so a script or a test never changes language because of the machine it
runs on. The words live in `cli/lang/en.json` and `cli/lang/pl.json`, with the same keys and placeholders in both
(`test/lang.test.mjs`, and `test/lang-groups.test.mjs` for every group file); a missing key falls back to English. A
command group can keep its words in its own file, `cli/lang/<lang>/<group>.json` (install, uninstall and sync use
`install.json`, update uses `update.json`, vendors uses `vendors.json`, manifest uses `manifest.json`, list and packs
use `list.json`, diff and the lines of `--merge` use `own-changes.json`, scan and lock use `scan.json`, tokens uses `tokens.json`, project export and import use
`project.json`, tasks uses `tasks.json`, hooks and guard use `hooks.json`, permissions, statusline install and config
use `settings.json`, agent-files uses `agent-files.json`, mcp-smoke uses `mcp-smoke.json`, mcp uses `mcp-server.json`, drift uses `drift.json`,
eval uses `eval.json`, rules --write uses `rules-files.json`, targets and the install hints use `targets.json`, the errors
of every command use `errors.json`), merged into the language. The help is one plain text per language, `cli/lang/<lang>/help.txt`; `test/lang-help.test.mjs`
holds both to the same commands, options and examples.

## What speaks Polish

| Command                                             | Polish                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `init` summary                                      | every line, the reasons in brackets too, except the vendor entries; skipped install notes stay English |
| `doctor` report                                     | every line, including the agent file reasons and the hook, delete guard and attribution lines          |
| `project list`, `project enable`, `project disable` | the table and the summary; the install lines stay English                                              |
| `rules --check`                                     | the summary and the skipped lines; rule titles stay English, like the rules                            |
| `drift`                                             | every line; `--json` stays English                                                                     |
| `eval` (static), `rules --write`                    | the report lines and the summary; found problems, skill names and prompts stay as they are             |
| `install`, `uninstall`, `sync`                      | every line and the `Try it` hints, except the agent-specific skip notes                                |
| `help`, `targets`                                   | every line; command names, options, paths and examples stay as they are                                |
| `update`                                            | every line and error, and the `sync` it runs after the move                                            |
| `vendors`, and the vendor lines of `init`           | the title and the labels; each entry (name, licence, notes, command) stays as written                  |
| `manifest`                                          | its own lines and the technology map; the problems `--check` finds stay English                        |
| `list`, `packs`                                     | the summary and the labels; skill titles and pack descriptions stay English                            |
| `scan`, `lock`                                      | the summary, the errors and the lock states; each scan finding stays English                           |
| `tokens`                                            | the table and its notes; `--markdown` (the generated tokens.md) stays English                          |
| `project export`, `project import`                  | the summary, the usage and the errors of the command; bundle problems stay English                     |
| `tasks`                                             | help, every line and error of its own; file contents, JSON and tracker answers stay as written         |
| `project` detection                                 | every line and error of the detection run; the notes kept in the profile and `--json` stay English     |
| `hooks`, `guard`                                    | every line and error; an agent's hook note and the guard's reasons stay English                        |
| `permissions`, `statusline install`, `config`       | every line and error; the reasons a profile command is skipped stay English                            |
| `agent-files`, `mcp-smoke`                          | every line and error; the status column of mcp-smoke and server stderr stay as they are                |
| `mcp`                                               | the start note and the error; tool names, descriptions and answers stay English                        |
| errors of every command                             | an unknown command, option, target, skill, source or rule, a missing project, an unreadable file       |
| everything else                                     | not yet: English only (`eval --live`, `lessons`, the listing of `rules`)                               |

`--json` always prints English, so a script reads the same words whatever `--lang` or `AGENT_SKILLS_LANG` says.
The rest follows command by command.

A module under `cli/lib/` that does not know the language throws `fail('error.<name>', { ... })` of `cli/lib/lang.mjs`: the
error carries its key, so the command line prints it in the person's language, while a caller in code still reads the
English message.

`tasks` runs inside the installed task skill too, without the CLI, so its words are copied into the skill:
`cli/lang/<lang>/tasks.json` is the source and `skills/task/scripts/lang/<lang>.json` the copy. `manifest --write`
refreshes the copies and `manifest --check` fails when one is missing or differs, like the shared templates.

`project` detection (`shared/scripts/project.mjs`, copied into the project skill) runs inside the installed project
skill too, so its words are copied the same way: the `detect.*` keys of `cli/lang/<lang>/project.json` are the source,
and `shared/scripts/lang/<lang>.json` and `skills/project/scripts/lang/<lang>.json` are the copies. The notes kept in
the profile and `--json` stay English.
