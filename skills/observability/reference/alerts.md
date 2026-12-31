# Targets, alerts, dashboards

## Contents

- A target
- The arithmetic
- An alert worth waking up for
- What silence means
- Dashboards
- Drill

## A target

"99.9 % of order requests in 30 days succeed" has four parts: which requests count, what is good, the share, the window. Count at the outermost place you control. Leave out what is the caller's fault (4xx), but watch it: a release that refuses everybody with 422 looks healthy.

Start a little below what you reach today. 100 % is not a target: it forbids every release. What a user does not notice deserves no nine more.

The budget is what is left: as long as there is some, ship; when it is spent, reliability comes before features. That is an agreement between people, so it is theirs to make.

## The arithmetic

```
$ node scripts/slo.mjs 99.9 --requests 1000000 --failed 400 --elapsed 6
target 99.9% over 30 days: 0.1% may fail, 43.2 minutes of full outage
1000000 requests in 6 of 30 days: 5000 may fail in the window, 400 did: 99.96% reached, 8% of the budget spent
burn rate 0.4 after 6 day(s): at this rate the budget lasts 75 days, the window has 30
alerts (both windows above the rate):
  page   burn rate 14.4 over 1 h and 5 min  = 1.44% of requests failing
  page   burn rate 6 over 6 h and 30 min  = 0.6% of requests failing
  ticket burn rate 1 over 72 h and 6 h  = 0.1% of requests failing
```

The burn rate says how fast the budget goes: 1 lasts exactly the window. An alert on the burn rate fires early when much fails and late when little does; a fixed "more than 1 % errors" does both wrong.

Few requests: with 200 a day one failure is already half a percent. Use a longer window, or a probe that places a test order every minute.

## An alert worth waking up for

| It must | Otherwise |
| --- | --- |
| mean that users are hurt now or within hours | a ticket or a chart |
| need a person, and allow them to do something | automate it, or drop it |
| say what, where, since when, how bad, and link the first step | the first ten minutes go on searching |
| stop by itself when it is over | people learn to ignore it |

Alert on what users feel (failures, slowness, no orders), not on every cause (CPU at 90 % may be good use of money). Exceptions that are causes, because they give warning: a disk that will be full, a certificate that ends, a queue that only grows.

```
Order requests fail (burn rate 14.4 for 1 h and 5 min)
Impact: <share> of the orders in the last hour failed
First step: dashboard "orders", then the last release; roll back as in <link>
Owner: <team>
```

Every page is looked at the next day: useful, or changed, or deleted.

## What silence means

A job that no longer starts reports nothing. Watch for the absence: "last success older than two intervals". The same for backups (and restore one now and then), certificates, and the monitoring itself: a check from outside that does not run on the same machine.

## Dashboards

One per service, readable in ten seconds, top to bottom: the promises with their targets; rate, errors and duration per entry point; the resources with limits; the services it depends on; the releases as lines across everything. A chart nobody would act on is removed.

## Drill

| Break | The signals must say |
| --- | --- |
| stop the database | which route fails since when, "connection refused" with the host, the alert within minutes |
| let a dependency answer after 30 seconds | slow, not broken; which dependency; the pool is filling |
| throw in one route for one customer | one search by request id shows the line of code |
| do not start the nightly job | an alert by breakfast |

Write down what could not be answered: that is the list of missing fields.
