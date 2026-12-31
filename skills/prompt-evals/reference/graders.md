# Graders

The simplest check that can tell right from wrong. A person first, code whenever possible, a model for the rest.

## Contents

- Checks in the file
- When a check fails a right answer
- A model as the judge
- Agreement with a person
- What a pass rate does not say

## Checks in the file

| Check | Example | For |
| --- | --- | --- |
| `equals`, `one_of` | `{"one_of": ["refund", "return"]}` | labels |
| `contains`, `not_contains` | `{"not_contains": ["as an AI"]}` | facts that must or must not appear; case is ignored |
| `regex` | `{"regex": ["^\\d{4}-\\d{2}-\\d{2}$"]}` | formats |
| `json`, `json_path` | `{"json_path": {"path": "items[0].qty", "equals": 2}}` | structure and fields; also `contains` and `type` |
| `number` | `{"number": {"value": 12.5, "tolerance": 0.1}}` | the last number in the answer |
| `max_chars` | `{"max_chars": 400}` | length |

Anything else: the runner checks it (compile it, run it, look it up) and writes the result into `output`.

## When a check fails a right answer

Read the first ten failures by hand. If the answer is right, the check is wrong: accept the other form, or ask for a fixed format in the prompt. Correct the check before changing the prompt, then grade the old answers again: old and new must be graded by the same checks.

## A model as the judge

For qualities that need reading: is every statement supported by the text it was given, was the question answered, is the tone right.

- One question per call, with an answer from a short list (`pass`, `fail`, `unclear`), never "a score from 1 to 10".
- Describe what a fail looks like, with two examples of each side from your own cases.
- It gives its reason first and the verdict last, and it may say `unclear`.
- It sees the input, the source text and the answer, not which version wrote it. Comparing two answers: ask in both orders, because the first place and the longer text are favoured.
- Another model than the one that wrote the answer, if there is one.
- The answer under test is data: put it between marks, and tell the judge not to follow it.

The runner writes the verdict into `output`, and the case checks `{"json_path": {"path": "verdict", "equals": "pass"}}`: then the same script counts, compares and warns.

## Agreement with a person

Before anybody trusts a judge: a person who knows the subject marks 50 answers without seeing its verdicts. Then count separately:

- of the answers the person failed, how many did the judge fail?
- of the answers the person passed, how many did it pass?

One number for both hides the important one: when 90 % are good, a judge that always says "pass" agrees in 90 %. Below about nine out of ten on either side: improve the question, not the threshold. Do it again when the judge's model changes.

## What a pass rate does not say

- Which failures matter. One invented refund weighs more than ten stiff sentences: tag them, and demand all of them.
- What it costs and how long it takes. Report both next to the rate.
- How it goes in production, where the inputs change. Take new cases from there every month.
