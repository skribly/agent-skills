# Run the live evals

Every skill's `evals/evals.json` holds at least four prompts that must trigger it and four near misses that must not
(the format: [reference/evals.md](../reference/evals.md)). `npm run check` grades their shape and routes them with
the free static router. The live run sends them through a real agent on your own machine and plan. It costs money,
so only a person starts it: never an agent, a schedule or CI, and the CLI refuses it inside an agent's shell.

## Run it

```sh
agent-skills eval --live --agent claude --runs 3                 # every skill
agent-skills eval --live --agent codex --runs 3 --skill commit   # one skill
agent-skills eval --live --agent gemini --runs 3 --out ~/eval-results
```

1. Run it in your own terminal, from the folder where the results should go (default `evals/results/`).
2. Read the printed number of runs and the estimated cost, then type `yes`. Anything else runs nothing.
3. Each trigger and near-miss prompt runs with the skill installed; each case runs twice, with the skill and without
   it (the baseline), in fresh temporary workspaces.
4. The summary prints the pass rate and, per case run, the token and cost difference with the skill against without
   it, and names the results file `evals/results/<date>-<agent>.json`. A second run on the same day gets `-2`.

## The results file

| Field                         | Meaning                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `passRate`, `passed`, `total` | prompts and cases with the skill that passed (the baseline is not counted)                   |
| `tokenDelta`, `costDelta`     | mean over the skills of (mean tokens or USD of a case run with the skill) minus (without it) |
| `skills[].prompts`            | trigger and near-miss prompts passed, of total                                               |
| `skills[].cases`              | cases passed with the skill and without it                                                   |
| `skills[].tokens`, `.cost`    | mean per case run with and without the skill, and the delta; `cost.estimated` when priced    |
| `skills[].failed`             | the prompts and cases that failed with the skill                                             |
| `version`                     | the version of agent-skills that ran the evals, so of its own skills too                     |

Claude Code prints its cost, so its numbers are measured. Codex and Gemini CLI print tokens only; their cost is
estimated from the assumed list price that the run also printed. Commit the file, or send it to a maintainer, to
compare a description change against the last run.

## Read and publish the results

```sh
agent-skills eval results                    # a table per agent from evals/results, runs nothing and costs nothing
agent-skills eval results --json             # the same rows for a script or a site
```

A run may cover one skill only, so each row is the newest run of that skill, with its own date, number of runs and
version. `~` marks a cost estimated from a list price and `-` something that was not measured.

In this repository the results live in `.docs/reference/evals/` and the page made of them is
`.docs/reference/eval-results.md`. After a run:

```sh
agent-skills eval --live --agent claude --runs 3 --out .docs/reference/evals
agent-skills eval results --out .docs/reference/evals --markdown > .docs/reference/eval-results.md
```

Commit both. `npm test` fails when the page no longer matches the files or the list of skills; run the second command
again then.
