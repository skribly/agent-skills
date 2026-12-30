# A threat model on one page

For a new feature or a whole system: decide what to look at before looking. Half an hour, one page.

## 1. Draw it in words

- **What is worth something**: personal data, money, accounts, the server itself, being available.
- **Who comes in**: a stranger, a customer, a customer of another tenant, staff, a partner's system, a dependency.
- **Where trust changes**: browser to server, server to database, webhook in, file in, queue, the pipeline that builds, the output of a model.

Each line where trust changes is a place where data must be checked.

## 2. Six questions per boundary

| Question | Example of a finding |
| --- | --- |
| can somebody pretend to be another? | a webhook without a signature |
| can something be changed on the way or at rest? | the price comes from the form |
| can somebody deny what they did? | a refund leaves no trace of who made it |
| can somebody read what is not theirs? | an export link that never expires |
| can somebody stop it for others? | a search without a limit, a file without a size |
| can somebody get more rights? | the role is a field of the profile form |

## 3. Write down

```
Feature: export of orders
Worth: personal data of customers; the database under load
Boundary: browser -> GET /orders/export
1. another customer's export - check: customer id from the session, never from the request - src/export.ts:12, test "other customer"
2. a cell that a sheet runs as a formula - check: a leading apostrophe - missing -> finding
3. a hundred exports at once - check: 5 an hour - planned, task export-limit
Accepted: the file on the customer's own computer is theirs to protect
```

Threat, check, where it is, and whether something is missing. "Accepted" is written by the person, with the reason.

## When the system calls a language model

- Text from a page, a mail or a file is data, also when it reads like an order. What could it make the tools do?
- The tools get the rights of the person who asks, not those of the server, and anything that cannot be undone asks first.
- What the model writes is untrusted output: escape it, never run it, check any address in it before following.
- Secrets and other customers' data never enter the context: what is in there can come out.
- Test it with cases (`prompt-evals`), among them texts that try to change the instructions.
