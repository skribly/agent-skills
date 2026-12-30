# Which move, and its safe order

Pick the row by the problem you can point at, not by taste. Each move is one step: tests, types and lint pass before the next.

| Problem in the code | Move | Not when |
| --- | --- | --- |
| a function does two things with a blank line between them | extract function | the pieces share five variables: extract the data first |
| the same lines in three places | extract, then replace one place at a time | two places that only look alike today and change for different reasons |
| a long list of parameters that travel together | parameter object | the function is called once |
| a flag parameter that picks one of two bodies | split into two functions | the flag comes from data |
| the same `switch` or `if` chain in several places | lookup table, then polymorphism if behaviour differs | it appears once |
| deep nesting | guard clauses that return early | the order of the checks has side effects |
| a file mixes a decision with input and output | pull the decision into a pure function, leave the calls outside | |
| a wrapper that only passes through | inline it | it marks a boundary you mock or replace |
| code nobody calls | delete it | it is reached by name: routes, reflection, templates, configuration |

## Safe order

**Extract function.** Copy the lines into the new function; pass what it reads as parameters and return what it writes; replace the original lines with the call; run the tests; only then rename or simplify inside.

**Change a signature with many callers.** Add the new function beside the old one; make the old one call the new one; move the callers in groups, green each time; delete the old one when `git grep -nw <name>` finds nothing.

**Rename.** Language server first, then search for what it cannot see: strings, templates, configuration, routes, translations, documentation, database values. A name in serialized data (JSON, a queue, a cookie) is a contract, not a name.

**Move to another module.** Move the file, leave a re-export at the old path, change the importers, remove the re-export last. Watch for an import cycle and for code that runs at import time.

**Split a class.** Move the data with the methods that use it, not alphabetically; the old class delegates until its callers are moved.

**Untestable code.** Find the one call that needs the network, the clock or the database; pass it in with today's value as the default; now the rest can be tested without changing any caller.

## Hidden behaviour that a refactor breaks

- the order of side effects, and of log lines or events somebody reads
- `null`, `undefined`, an empty string and a missing key becoming one another
- an error type or message a caller matches on
- eager becoming lazy (or the reverse): a query per item, a file kept open, an exception raised later
- the identity of an object that was reused, cached or compared
- floating-point sums added in another order

A characterization test for each one that applies is cheaper than the review comment.
