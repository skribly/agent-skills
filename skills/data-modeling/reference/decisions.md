# Data modeling decisions

## Contents

- Keys
- One table or several
- Status and time
- History
- Deleting
- Tenants
- Trees
- JSON
- Kinds of a thing
- Indexes
- Numbers, text, time

## Keys

| Key | For | Against |
| --- | --- | --- |
| `bigint` generated | small, fast, in order | can be guessed and counted from outside; made by the database only |
| UUIDv7 | made anywhere, roughly in order, safe to show | twice the size, tells when it was made |
| UUIDv4 | says nothing | random order makes large indexes slow |
| the business number | already there | it changes, is typed wrongly, is reused |

Never the e-mail address as the key: it changes. `int` ends at 2.1 billion, and gaps count.

## One table or several

Split when the parts live at different times, change at different rates, or have different rules on who may read. Join tables get the primary key (a, b), and a name of their own as soon as they carry facts: `membership` with `role` and `since`, not `users_groups`.

Copy a value only when the copy is the fact: the price paid, the address delivered to. A copy for speed needs a named owner who keeps it right, and a query that finds the differences.

## Status and time

- A status with a CHECK, and the allowed changes in one place in the code. More than one flag (`is_paid`, `is_shipped`, `is_cancelled`) allows states that make no sense.
- "When" says more than "whether": `cancelled_at` instead of `is_cancelled`, with `cancelled_by` if somebody will ask.
- Two columns that depend on each other get a CHECK: `(status = 'paid') = (paid_at IS NOT NULL)`.

## History

| The question | Model |
| --- | --- |
| who changed what? | an append-only audit table: when, who, which row, old, new |
| what did it look like on 3 March? | versions with `valid_from` and `valid_to`, no overlaps (an exclusion constraint) |
| what did we promise the customer? | copy the values into the document (order, invoice) |
| how did it come to this? | events as the source; expensive to run, only when the events are the product |

## Deleting

Default: really delete, after an audit line. `deleted_at` only with an answer to all of these: every query filters it (a view or a policy, not discipline), UNIQUE counts only living rows (a partial index), what happens to the children, when it is really deleted, and how a person's right to erasure is met.

## Tenants

`tenant_id` on every table, first in the keys and indexes, in the foreign keys as well: `(tenant_id, customer_id)` so that a row cannot point at another tenant's. Row-level security as a second net. A database per tenant only when a contract asks for it: every migration then runs once per customer.

## Trees

| | Read a subtree | Move a node | |
| --- | --- | --- | --- |
| `parent_id` | recursive query | one row | the default |
| path (`/1/7/42`) | prefix search | the whole subtree | read often, moved rarely |
| closure table | one join | many rows | any depth, heavy reading |

Forbid cycles in the code that moves, and test it.

## JSON

Good: settings nobody filters by, an answer from outside kept as it came. Bad: anything you join, sum, need to be unique or need to be there. A key that every query reads is a column that nobody admitted. Bring it out with a generated column first.

## Kinds of a thing

Payment by card or by transfer: one table with a `kind`, nullable columns and a CHECK per kind, while there are few and they share most fields; a table per kind with the shared key once they differ. "A comment on anything" (`target_type`, `target_id`) cannot have a foreign key: one nullable foreign key per target with a CHECK that exactly one is set.

## Indexes

Primary key and UNIQUE bring their own. Then one per foreign key, and one per frequent question: `=` columns first, then range, then sort. Name the question next to each. A partial index for the rare interesting rows (`WHERE status = 'open'`).

## Numbers, text, time

- `numeric(12, 2)` or whole minor units plus a currency column; never `float`.
- PostgreSQL: `text` with a CHECK on the length. MySQL: `varchar(n)` in `utf8mb4`.
- An address is compared without case: a unique index on `lower(email)`.
- A moment: `timestamptz` or UTC. A day: `date`. A future appointment: local time plus the name of the zone, because the rules of the zone may change.
