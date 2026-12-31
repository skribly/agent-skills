# From a request to tables

The request: "Customers book a seat in a class. Classes repeat every week. We need to know who came."

## 1. Words

`class` is two things here: the offer ("yoga, Tuesday 18:00") and one evening of it. Two names: **course** and **session**. "Who came" is a fact about a booking, not a second list.

Must never happen: more bookings than seats; the same customer twice in one session; a booking for no session.

Questions: free seats of the sessions of this week (constantly); my bookings, newest first; who came to this session.

## 2. Tables

```sql
CREATE TABLE customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL
);
CREATE UNIQUE INDEX customers_email ON customers (lower(email));

CREATE TABLE courses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL
);

CREATE TABLE sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  seats int NOT NULL CHECK (seats > 0),
  UNIQUE (course_id, starts_at)
);
CREATE INDEX sessions_starts_at ON sessions (starts_at);

CREATE TABLE bookings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id bigint NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  customer_id bigint NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  booked_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  attended boolean,
  CHECK (attended IS NULL OR cancelled_at IS NULL)
);
CREATE UNIQUE INDEX bookings_once ON bookings (session_id, customer_id) WHERE cancelled_at IS NULL;
CREATE INDEX bookings_session ON bookings (session_id);
CREATE INDEX bookings_customer ON bookings (customer_id, booked_at DESC);
```

## 3. The rules and who keeps them

| Rule | Kept by |
| --- | --- |
| nobody twice in one session | the partial UNIQUE index: a cancelled booking does not block a new one |
| no booking without a session | the foreign key |
| came or not only for a booking that stands | the CHECK |
| not more bookings than seats | code: lock the session row, count, insert, in one transaction; a test with two connections proves it |

The last one is named in the report, because the next program that writes bookings has to know it.

## 4. The check

```
$ node scripts/schema-check.mjs schema.sql
schema-check: 4 table(s), 3 foreign key(s), 0 finding(s)
$ node scripts/schema-check.mjs schema.sql --mermaid
erDiagram
  customers {
    bigint id PK
    text name
    text email
  }
  courses {
    bigint id PK
    text title
  }
  sessions {
    bigint id PK
    bigint course_id FK
    timestamptz starts_at
    int seats
  }
  bookings {
    bigint id PK
    bigint session_id FK
    bigint customer_id FK
    timestamptz booked_at
    timestamptz cancelled_at
    boolean attended
  }
  courses ||--o{ sessions : "course_id"
  sessions ||--o{ bookings : "session_id"
  customers ||--o{ bookings : "customer_id"
```

## 5. The questions as SQL

```sql
-- free seats this week: bookings_session answers the count
SELECT s.id, s.starts_at, s.seats - count(b.id) AS free
FROM sessions s LEFT JOIN bookings b ON b.session_id = s.id AND b.cancelled_at IS NULL
WHERE s.starts_at >= $1 AND s.starts_at < $2
GROUP BY s.id ORDER BY s.starts_at;
```

Open question for the owner: may a customer book again after cancelling? The index above says yes.

## What it looked like before

The first idea was `courses.participants` as a JSON list. It answers "who is in it" and fails at everything else: two people booking at the same moment overwrite each other, "my bookings" reads every course, and a deleted customer stays in the list.
