# The first hour

## Contents

- Who does what
- Roll back or go forward
- When data is wrong
- When something leaked
- Updates
- What makes it longer

## Who does what

One person decides, one works on the system, one writes to the others. In a small team one person does all three, and then the order matters: decide, act, write, every fifteen minutes. The agent keeps the notes and the clock and gathers facts, and does not act on production by itself.

## Roll back or go forward

| Roll back when | Go forward when |
| --- | --- |
| it began with the release, whatever the cause | the release changed data that the old version cannot read |
| nobody knows the cause yet | the old version has a worse problem |
| the fix is "a small change" that has not been tested | the fix is one setting and can be seen at once |

Before rolling back, look at the migrations of the release: added columns do no harm; a dropped or renamed one means that the old version will fail as well. Then: switch the feature off, or a new release that brings the old behaviour back.

Did it help? Look at what users do, not at whether the deploy went through. No effect after the time you had named: the release was not it. Note it and take the next suspect.

## When data is wrong

1. Stop what writes it, even if that takes the feature down: every minute makes the repair larger.
2. Copy the state before repairing (a snapshot, a table beside it).
3. Find the first wrong row and the last one: by the time of the release, by the version in the log.
4. Write the repair as a script that first only counts, then changes in batches, and can run twice (`db-migrations`, backfill). Somebody else reads it.
5. Restore a backup into a second database and take from it what is needed. Restoring over the live one loses everything since.

## When something leaked

A key, a password or customers' data in the wrong hands is always severity 1.

1. Withdraw the key and issue a new one. Deleting the commit is not enough: it has been copied.
2. Close the way, keep the evidence: logs, access records, a snapshot. Do not clean up.
3. What could be reached with it, since when, and what does the log say was?
4. Tell the person responsible at once: laws set short deadlines for reporting (in the EU 72 hours to the authority for personal data). Whether and how to report is decided by them with legal advice, not by the agent.

## Updates

On a fixed rhythm, also when there is nothing new. What users notice, what they can do, when the next word comes. No cause until it is certain, no names, no promises.

```
14:10 Some orders are failing since 13:58. Your basket is kept. We are working on it. Next update 14:30.
14:30 We have undone this morning's change and orders go through again. We are watching. Next update 15:00.
15:00 Resolved: orders have worked since 14:24. Between 13:58 and 14:24 about one in three failed. Failed orders were not charged.
```

Every number in an update is measured or left out.

## What makes it longer

- Searching for the cause while the rollback waits.
- Three changes at once: it is better, and nobody knows why.
- Restarting before the logs are saved.
- "It cannot be our release": look at the time, not at the diff.
- Silence: everybody asks, and the one who works answers.
