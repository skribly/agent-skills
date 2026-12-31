# A postmortem that changes something

Within days, while people remember. For severity 1 and 2, and for near misses that teach something. At most two pages.

## Contents

- Blameless, and still precise
- The timeline
- Causes, not the cause
- Tasks that get done
- Check before sharing

## Blameless, and still precise

"A person ran the script on production" becomes "the script asks for no confirmation, and both terminals look the same". Whoever acted did what seemed right with what they saw. Ask what they saw. If the answer is "be more careful", the search is not finished.

## The timeline

```
$ node scripts/timeline.mjs notes.md --date 2026-05-04 --offset +02:00
| UTC | Source | What |
| --- | --- | --- |
| 2026-05-04 11:58 | notes | **started** v1.4.0 live |
| 2026-05-04 12:02 | notes | **detected** alert, 5xx on POST /orders at 31% |
| 2026-05-04 12:05 | notes | **acknowledged** by the person on call |
| 2026-05-04 12:20 | notes | rolled back v1.4.0, token=*** |
| 2026-05-04 12:24 | notes | **mitigated** 5xx back under 0.1% |

- time to detect: 4 min
- time to acknowledge: 3 min
- time to mitigate: 26 min

Not marked in the notes: resolved.
```

Facts with their time, no judgements. The times between the marked moments show where the minutes went: here most of them passed between knowing and rolling back.

`suspects` lists what came before the start. The time of a commit is not the time of its deploy: check that against the deploy log.

## Causes, not the cause

Ask four questions, and accept several answers to each:

1. **What broke?** The trigger and the condition that was already there: the release, and a column without a default.
2. **Why did it get this far?** Tests, review, staging: which of them could have seen it, and why did it not?
3. **Why did it take this long to notice?** Who noticed: an alert or a customer?
4. **Why did it take this long to stop?** Was the way back known, quick, tried before?

Prove each cause as in `debug`: it explains what was seen, and without it, it does not happen. What cannot be proved is called likely.

Also: what went well, and where were we only lucky? Luck does not repeat.

## Tasks that get done

| Strong | Weak |
| --- | --- |
| it cannot happen any more: a constraint, a type, a step removed | "take care" |
| it is noticed at once: an alert on what users feel | another line in a document |
| it is undone in a minute: a switch, a rollback that is practised | a training |

Three to five tasks, each with one owner, a date, and how one sees that it is done. At least one that prevents, one that notices earlier or stops faster. They go into the tracker like all other work (the `tracker-write` skill, after a yes). Look at the list again after a month: open ones are done or dropped, on purpose.

## Check before sharing

No customer names, tokens or inner addresses; every number has a source; whoever took part has read it.
