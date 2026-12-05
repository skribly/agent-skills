# Drafts: PR/MR description and tracker comment

Write the draft to a file, show it, change nothing in the tracker or the remote yourself.

## Facts first (cheap)

- `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD`.
- STATE.md (`Done`, `Checks`, `Decisions`) and TASK.md or SPEC.md acceptance criteria.
- Free-text notes the user gave after the keyword (`/task 123 pr mention the API change`).

## `pr`: `.tasks/<id>/PR.md`

```markdown
<title in the commit convention, without trailing period>

## What
- <behaviour change, user-facing first>

## Why
<link to the task + one sentence>

## How to test
1. <steps a reviewer can follow, with URL>

## Notes
- <migrations, flags, follow-ups, screenshots to add>
```

Keep it short; reviewers skim. No "Generated with" lines or agent mentions. Then tell the user how to open it,
e.g. `gh pr create --base <target> --title "<title>" --body-file .tasks/<id>/PR.md` or `glab mr create ...`.
Run it only if the user asks.

## `comment`: `.tasks/<id>/COMMENT.md`

`node scripts/tasks.mjs comment-draft <id>` creates the skeleton with the recent commits. Fill it for the
reporter or PM, not for developers: what changed for them, where to check it (URL, steps), what is still open.
Write in the language of the tracker conversation. Show it.

Publishing is a separate, explicit step: only after the user says so in this conversation run
`tasks comment-draft <id> --post` (preview), then `--post --yes`.
