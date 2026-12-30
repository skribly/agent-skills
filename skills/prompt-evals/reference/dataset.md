# The cases

## Contents

- Where they come from
- How many
- A good case
- Hold some back
- Agents
- A worked example

## Where they come from

In this order: failures users reported; answers a person corrected; thirty real inputs read one by one (the best hour of the whole work); the edges you can think of; written by a model, and then checked one by one.

Read the failures first and sort them by what went wrong. The groups are the tags, and the largest group is what to fix first.

Real inputs hold personal data: replace names, numbers and addresses before the file enters the repository.

## How many

| Cases | What you can see |
| --- | --- |
| 5 | whether it works at all |
| 20 to 30 | large changes; enough to start |
| 100 | differences of about ten points |
| 400 | differences of about five points |

With 20 cases, 16 passed means "between 58 % and 92 %". The script prints that range so that nobody reports "80 %" as a fact. Several runs per case show how steady an answer is; they do not replace more cases.

## A good case

- One reason to fail. Two qualities are two cases or two checks.
- Two people who know the subject give the same verdict. If they do not, the task is unclear, not the model.
- The check accepts every right answer. Test it with a right answer written in another way, and with a wrong one that sounds good.
- Both sides: for each "must refuse" a similar one that it must answer, or the best prompt is one that refuses everything.

Tags for: the kind of request, the language, long and short input, missing information, and attempts to change the instructions.

## Hold some back

Keep about a fifth away from the daily work and grade it once before a release. A prompt that was tuned on the cases it is graded on knows them. When the held-back ones are clearly worse, the prompt has learned the cases.

## Agents

- Grade what is true afterwards: the row is there, the test is green, the file is unchanged. Not the way it took: there is more than one.
- Every run starts from the same state: a new folder or database.
- Record steps, tool calls, time and cost, and set limits: an answer after 80 steps is a failure too.
- Cases where the right thing is to do nothing, or to ask.
- The runner writes the end state into `output` as JSON, and `json_path` checks it.

## A worked example

Three cases, two runs of one of them, an old and a new prompt:

```
$ node scripts/grade.mjs cases.jsonl new.jsonl --against old.jsonl
grade: 2 of 3 case(s) pass (66.7%, 95% interval 20.8% to 93.9%)
by tag: other 1/1, refund 1/2
unstable: refund-2 (1/2)
fail  refund-2  json_path: is not JSON
against the old answers: 2 -> 2 passed; better none; worse none
not enough to tell a change from luck (sign test p = 1.000): add cases or runs before claiming one is better
```

`refund-2` was wrong and is now right in one of two runs, so it still fails: the second answer began with "Sure!" in front of the JSON. The next change is the format, not the wording about refunds. And three cases prove nothing: the interval says so.
