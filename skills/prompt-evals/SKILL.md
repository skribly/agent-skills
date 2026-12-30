---
name: prompt-evals
description: Tests a prompt, a model choice or an agent like code - collects cases from real failures, grades the answers with checks that need no model, says whether a difference between two versions is more than luck, and keeps the set as a regression test. Use for "/prompt-evals", "$prompt-evals", "is the new prompt better", "evaluate this agent", "write evals for our LLM feature", "can we switch to a cheaper model", "the assistant answers differently every time". Not for the skills of this library or ordinary unit tests.
license: MIT
compatibility: Requires Node.js 20+; the project's own code calls the model.
metadata:
  title: Evals for prompts and agents
  category: quality
  tags: llm, prompts, evals, agents, regression
  stacks: llm
  version: 0.7.0
---

# Prompt evals

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

"It looks better" after three tries is a mood. Change the prompt only against cases, and look at what failed before looking at the number.

## 1. What is good

One sentence per quality that matters, each with its price when it is missing: right category, valid JSON, no invented order number, refuses what it must. Not "helpful".

## 2. Cases

Copy [templates/cases.jsonl](templates/cases.jsonl) to the project's test folder, one JSON object per line: `id`, `input`, `tags`, `expect`. First 20 to 30: real failures, the common case, the edges, and inputs where the right answer is "no" or "I do not know". Remove personal data. Check the file with `node scripts/grade.mjs check <cases.jsonl>` (path relative to this file). Where cases come from, how many, what to hold back: [reference/dataset.md](reference/dataset.md).

## 3. Answers

A small runner in the project's language calls the real code path (same prompt, model, tools and settings) and writes one line per run: `{"id": "...", "output": "..."}`. Three runs per case when answers vary. Say what it costs (cases x runs x tokens) and wait for the OK before running it.

## 4. Grade

`node scripts/grade.mjs <cases.jsonl> <answers.jsonl>` prints the pass rate with its 95 percent interval, by tag, unstable cases and why each failed.

| To check | With |
|---|---|
| a label, a number, a format, a field, a forbidden phrase | a check in `expect` |
| what an agent did | the state afterwards (row, file, test), written into the output |
| tone, faithfulness, completeness | a judge model, first compared with a person: [reference/graders.md](reference/graders.md) |

## 5. Compare and change

One change at a time. `node scripts/grade.mjs <cases> <new> --against <old>` names the cases that got better and worse and says whether that is more than luck. Every "worse" is read by a person: a higher rate can hide a new failure that matters. Then the held-back cases, once.

## 6. Keep it

Cases, runner and the accepted pass rate live in the repository; run them when the prompt, model or tools change. Every failure from production becomes a case first and a fix second.

## Rules

- Never loosen a check to pass it, never copy a case into the prompt. Never state a rate without the number of cases.
- Keys come from the environment; the script itself calls no model.

## Report

```
cases 42 (refund 12, order 20, refusal 10) x 3 runs · model and prompt version
before 31/42 -> after 38/42, better 8, worse 1 (refusal-3: now answers) · p = 0.039
decision: keep | not yet, because <case>
```
