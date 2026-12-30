# Changing an API that people use

## Contents

- Does it break somebody?
- Breaks that no document shows
- A worked comparison
- The way out
- Removing

## Does it break somebody?

| Change | Request | Answer |
| --- | --- | --- |
| add an optional field | safe | safe, if callers ignore what they do not know |
| add a required field | breaks | safe |
| remove a field | safe, if it is ignored from now on | breaks |
| rename | breaks | breaks |
| optional becomes required | breaks | safe |
| always there becomes optional or null | safe | breaks |
| a new enum value | safe | breaks callers that handle every case |
| an enum value less, a shorter maximum | breaks | safe |
| another type or format, a number becomes a string | breaks | breaks |
| a new demand to sign in, a narrower permission | breaks | - |

## Breaks that no document shows

Another default sort or page size; a list that was complete and is now paged; an empty list that becomes 404; an error code that a caller compares; a lower rate limit; an answer that takes longer than the caller waits; rounding; a field with the same type and a new meaning. The last one is the worst: use a new name.

## A worked comparison

```
$ node scripts/openapi-review.mjs openapi.yaml --against openapi.old.yaml
openapi-review: 4 breaking change(s) against openapi.yaml, 0 operation(s) added
breaking  GET /orders  operation-removed  gone, and it was never marked deprecated
breaking  POST /orders  field-required  currency is now required
breaking  GET /orders/{id}  field-removed  total is gone from the answer
breaking  GET /orders/{id}  enum  status: may now be refunded, which an old client does not know
design: 2 operation(s), 1 finding(s)
medium  POST /orders  open-write  a write anyone may call: is that meant?
```

The type of the path parameter `id` changed from integer to string as well, and the script is silent: a server that accepts any text still accepts the old numbers. In an answer the same change would break.

`total` became `total_minor`: keep `total` for now, fill both, mark it `deprecated: true`. `currency` gets a default, the one that was meant until today. The enum value is allowed only if the document always said that values may be added.

## The way out

1. **Add** the new field, parameter or operation beside the old one. Both are filled and both are tested.
2. **Tell**: `deprecated: true` in the document, a `Deprecation` and a `Sunset` header on the answer, a line in the changelog with what to use instead and until when.
3. **Watch**: count the use of the old one per caller. Without a count nobody can ever remove anything.
4. **Move** your own callers first, then write to the others by name. An app on people's phones moves when they update it: months.
5. **Remove** when the count has been zero for a full business cycle, or on the date you announced.

## Removing

A removed operation answers 410 with the address of its successor for a while, not a bare 404. Remove its tests, its document entry and its special cases in the code in the same change. Nobody may lose access to their data by it: name the export.
