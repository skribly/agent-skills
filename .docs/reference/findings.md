# Findings file

The `review` and `security-audit` skills print their findings in chat and can also keep them as data:
`.skribly/findings/<skill>.json`, one file per skill, replaced on each run. A person opens it, CI can fail on a
`critical` or `high` finding, and Skribly Agent shows it next to the diff. The same file comes out with or without
the Agent.

## Writing it

The skill pipes its own report to the script it carries:

```sh
node scripts/findings.mjs write --skill review --base develop < report.txt
node scripts/findings.mjs check .skribly/findings/review.json
```

`write` keeps the lines it knows and ignores the rest:

- the review form: `[high] src/cart.ts:88  what is wrong  -> the fix`;
- the audit table row: `| high | config/app.php:12 | issue | evidence | fix |`;
- `Verdict: ...`.

## The shape

Version 1, described by [`schema/findings.schema.json`](../../schema/findings.schema.json):

| Field       | What it holds                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| `version`   | `1`                                                                                                           |
| `skill`     | the skill that wrote it                                                                                       |
| `createdAt` | when, as an ISO date                                                                                          |
| `base`      | the git ref of the diff, or null                                                                              |
| `verdict`   | the verdict line, or null                                                                                     |
| `findings`  | worst first: `severity` (critical, high, medium, low, info), `file`, `line` or null, `message`, `fix` or null |

A location is a path relative to the project; an absolute path or one with `..` is dropped. Text that looks like a
secret becomes `[redacted]`. A symbolic link or junction anywhere on `.skribly/findings/<skill>.json`, a dangling
one included, is refused and nothing is written; the file is written to a temporary name and renamed into place. At most 500 findings, 500 characters each. `.skribly/` belongs to the person's working
tree and is never committed.
