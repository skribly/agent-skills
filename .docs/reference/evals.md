# Evals

Every skill carries `evals/evals.json`: prompts that must trigger it, near-miss prompts that must not, and the
checks a run must pass. `agent-skills eval` grades them. The static mode is the default, deterministic and free, and
runs in `npm run check`; a live agent run happens only when a person asks for it and confirms its estimated cost.

## The file

The shape follows [agentskills.io: evaluating skills](https://agentskills.io/skill-creation/evaluating-skills) and
the trigger queries of [optimizing descriptions](https://agentskills.io/skill-creation/optimizing-descriptions),
with one addition, `checks`.

```json
{
  "skill_name": "commit",
  "evals": [
    {
      "id": 1,
      "prompt": "Write a Conventional Commit for the changes in src/api/users.ts and commit after I check it.",
      "expected_output": "A message in the project's convention and the exact file list; nothing is committed before approval.",
      "assertions": ["git log shows no new commit before approval"],
      "files": [],
      "checks": [{ "file": ".git/COMMIT_EDITMSG" }]
    }
  ],
  "trigger_queries": {
    "should_trigger": ["commit this", "split the auth fix and the typo fix into clean commits", "..."],
    "should_not_trigger": ["Merge this branch into develop and delete it.", "..."]
  },
  "checks": [
    { "file": "scripts/convention.mjs" },
    { "run": ["node", "{skill}/scripts/convention.mjs"], "exit": 1, "output": "not a git repository" }
  ]
}
```

| Field                                | Meaning                                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `skill_name`                         | the skill's `name`                                                                                                                                                                                               |
| `evals[]`                            | test cases for an agent run: `id` (unique integer), `prompt`, `expected_output`, optional `assertions` (read by a person or a grader), `files` (inputs inside the skill folder) and `checks` (see below)         |
| `trigger_queries.should_trigger`     | at least 4 realistic prompts the skill must catch: casual and precise, some that never name the skill                                                                                                            |
| `trigger_queries.should_not_trigger` | at least 4 near misses: prompts that share words with the skill but need another skill or none                                                                                                                   |
| `checks[]` (top level)               | static checks of the skill itself, run by the static mode                                                                                                                                                        |
| `evals[].checks[]`                   | checks of an agent run, run in the agent's workspace after the prompt                                                                                                                                            |
| check `{ "file": "path" }`           | the file exists (relative to the skill folder, or to the workspace in an agent run)                                                                                                                              |
| check `{ "run": ["node", ...] }`     | the command exits with `exit` (default 0) and its output matches the regular expression `output` (case-insensitive); `input` goes to standard input; `{skill}` is the skill folder, `{workspace}` the run folder |

A run check is `["node", "<script>", ...arguments]` and nothing else, so checks stay portable, cost nothing and
cannot run code the skill does not ship. It is refused, and the eval fails with the reason, unless:

- the first item is `node` and the second is the script: a relative path (optionally `{skill}/...`) without `..`,
  not absolute, whose real path is a file inside the skill folder (a link that leads out is refused);
- no node option comes before the script (`-e`, `-p`, `--require`, `--import` and the rest);
- the later arguments use no placeholder other than `{skill}` and `{workspace}`.

Checks run in an empty temporary folder with a temporary `HOME` and a minimal environment, so a script that writes
files writes them there. `manifest --check` reports a check that would be refused.

The run checks of skills outside this repository run only with `--allow-checks`; without it they are reported as
skipped. File checks always run. An `output` pattern is at most 200 characters, may not nest a quantifier inside a
quantified group or use a backreference (both can hang the match), and is matched against the first 64 KB of output.

A crafted evals file or skill folder is refused before anything is copied or run:

- a skill from `--skills-dir` needs a name of `a-z`, `0-9` and `-` that equals its folder name;
- a `files` entry is a relative path without `..` or a placeholder whose real path is a file inside the skill folder;
- no prompt starts with `-`, which the agent's command line would read as an option;
- in an agent run every workspace path stays inside the temporary root, the symbolic links of a skill are not copied,
  and a run check executes the script of the original skill folder, not the copy the agent could have changed.

## Static mode

```sh
agent-skills eval                      # every skill
agent-skills eval --skill commit,merge # some skills, still routed against all of them
agent-skills eval --verbose            # also the prompts and checks that pass
agent-skills eval --json
agent-skills eval --skills-dir ~/Downloads/their-skills                  # third-party skills, script checks skipped
agent-skills eval --skills-dir ~/Downloads/their-skills --allow-checks   # after reading their scripts
```

For each prompt a lexical router ranks every skill by its name and description (BM25 over the stemmed words, plus
the quoted trigger phrases of the `Use for` clause). A `should_trigger` prompt passes when the skill ranks first with
a score of at least 4 and either a matched trigger phrase, an explicit `/name` or `$name`, or at least two matching
words. A `should_not_trigger` prompt passes when it does not. A `Not for "..."` sentence in the description lowers
the score of a prompt that contains every word of one of its phrases, and its words never count for the skill.

When a description does not route its own prompts, improve the description, not the prompt: add the phrase people
type, split a phrase that only matches as a whole (`"split this file"` and `"split this function"` instead of
`"split this file/function"`), or name a near miss in a `Not for` sentence. The static router is a proxy for an
agent's choice; it catches descriptions that lost their words, not every routing mistake a model can make.

## Description check

`manifest --check` also checks each description:

- under 1,024 characters (the [Agent Skills specification](https://agentskills.io/specification)), and the listing
  entry `name: description` under 1,536 characters (the [Claude Code](https://code.claude.com/docs/en/skills)
  listing cap);
- the use case first: no opening such as "This skill" or "Use for", and at least 40 characters of what the skill does
  before its `Use for` or `Use when` clause;
- a `Use for` or `Use when` clause with the trigger phrases;
- an `evals/evals.json` in the shape above, with at least 4 prompts in each list and none in both.

## Agent mode (live)

```sh
agent-skills eval --live --agent claude --skill commit
agent-skills eval --live --agent codex --skill commit --runs 3
agent-skills eval --live --agent gemini --runs 3 --out ~/eval-results
```

The live mode (`--agent` alone means the same) runs each prompt and case through a real agent (`claude -p` with
stream JSON, `codex exec --json` or `gemini -p` with stream JSON) in a fresh workspace that holds only the skill under
test, then checks whether the skill was invoked and runs the case's checks there. Each case runs a second time
without the skill, as the baseline. Before anything runs it prints the number of runs, the estimated tokens and the
estimated cost at assumed list prices, and asks for a yes. Any other answer, or none (a closed input in CI), cancels
it and nothing is billed; inside an agent's shell (`CLAUDECODE`, `CODEX_SANDBOX` or `GEMINI_CLI` set) it is refused.
Cases without checks are reported for grading by hand. The temporary workspaces are removed when the run ends;
`--keep` keeps them and the summary names their folder, to grade those cases or read what the agent did.

The run writes `evals/results/<date>-<agent>.json` (or into `--out <dir>`): the pass rate, and per skill the prompts
passed, the cases passed with and without the skill, and the token and cost delta of a case run with the skill
against without it. [how-to/evals.md](../how-to/evals.md) walks through a run and every field.
`agent-skills eval results` reads those files, free of charge: the newest measurement of every skill per agent as a table,
as JSON, or with `--markdown` as the page to publish.
