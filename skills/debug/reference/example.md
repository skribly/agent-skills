# A worked example

A small sample project; the script output is real, the story around it is an illustration. The report: "creating an order fails sometimes". The log holds this trace.

```
$ node scripts/trace.mjs crash.log
error: TypeError: Cannot read properties of undefined (reading 'reduce')
frames: 4, in this project: 2
1. src/orders.mjs:2  total
   return items.reduce((sum, i) => sum + i.price * i.qty, 0);
   last changed: 44d41d5d 2026-12-30 feat: orders
2. src/server.mjs:6
   try { res.status(201).json({ total: total(req.body.items) }); } catch (e) {}
   last changed: 44d41d5d 2026-12-30 feat: orders
```

1. **What it says.** `items` is undefined in `total`, and it came from `req.body.items`. The line that throws is not the cause: `total` does what it should with a list.
2. **Hypotheses.** (a) a client sends no `items`; (b) the body is not parsed for some content types. Cheapest test for both: one request each.
3. **Test.** An empty JSON object as the body: the same error. A correct body with the header `text/plain`: another error, earlier. So (a) is confirmed, (b) is a different bug and goes on the list.
4. **Cause.** The route never checks its input, and its empty `catch` hides the error, which is why it was reported as "sometimes" and not as "without items".
5. **Fix.** Validate at the route and answer 422 naming the field. Not `items?.reduce` in `total`: that would store an order of 0.
6. **Proof.** The request without `items` answers 422, the regression test is red without the fix, the other callers of `total` pass a list.

```
Cause: POST /orders passes an unchecked body.items to total() (src/server.mjs:6)
Evidence: {} as the body gives the reported trace; a body with items does not
Fix: 422 when items is missing, the empty catch removed
Verified by: the same request, and test "order without items is refused" (red before, green after)
```

## What goes wrong most often

- The fix lands on the line of the trace. The trace shows where the value was used, not where it went bad.
- Two things are changed at once and the bug is gone: nobody knows which one did it. Undo one.
- "Cannot reproduce" after one try. Measure a rate (`flaky.mjs`) or copy the failing data (without personal data).
- The hypothesis explains one symptom of three. It is wrong or incomplete.
