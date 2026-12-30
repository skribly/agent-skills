# A worked example

The script output is real, from a small sample project.

**Where.** `hotspots.mjs` ranks by commits x complexity. In a real history the commit counts differ, and they decide more than the size does.

```
$ node scripts/hotspots.mjs
hotspots: 3 code file(s) changed in the last 12 month(s), the top 3 by commits x complexity
commits  lines  longest block  deepest  file
      1      8              5        2  src/server.mjs
      1      7              1        1  src/orders.mjs
      1      2              0        0  src/mail/receipt.mjs
```

**Goal.** "The handler of POST /orders can be called without a server." Frozen: the route, its answers, `routes(app, db)`.

**Pin it down first.** Three tests against the running route: a correct order (201 and the total), an empty list (201 and 0), a body without items (no answer at all: odd, recorded as it is, written on the follow-up list).

**One move.** Extract function: the body of the handler becomes `create(req, res)`, the route passes it on. Tests green.

**Was anything public lost?**

```
$ node scripts/surface.mjs --base main
surface: 1 changed code file(s) against main: 0 removed, 0 changed, 0 moved, 0 added
the public surface is unchanged
```

**Report.**

```
Goal: the POST /orders handler can be called on its own - done in 1 step
Steps: extract create() in src/server.mjs - tests 3 of 3, lint ok
Tests added: test/server.test.mjs (committed first)
Public surface: unchanged. src/server.mjs: longest block 5 -> 2, deepest level 2 -> 1
Follow-ups, not done here: a body without items gets no answer; the whole body goes to the log
```

## When it goes wrong

- A test turns red after a move and the fix is "obvious". Undo the move: the test has just told you about behaviour you did not know.
- `surface.mjs` lists a removed name with 0 uses. In a library that is still a breaking change; in an application check the names built from strings first.
- The diff has 900 lines. Split it by move: a commit with only renames is read in a minute.
