---
id: go/context-first-parameter
title: "A `context.Context` is the first parameter of the function that needs it and is never stored in a struct."
severity: medium
applies: "*.go"
check: '\bstruct\s*\{.*\bcontext\.Context\b|\([^()]*,\s*\w+\s+context\.Context\b'
source: "Go standard library, package context"
url: https://pkg.go.dev/context
since: 0.3.0
---

## Why

The context carries the deadline and cancellation of one request. Kept in a struct it outlives that request and cancels the wrong work, or none.

## Fix

Name it `ctx`, pass it as the first argument down every call that does I/O, and pass `context.TODO()` only while a caller is not yet wired.

## Examples

```go
// bad
type Store struct{ ctx context.Context; db *sql.DB }
func Load(id int64, ctx context.Context) error
// good
func (s *Store) User(ctx context.Context, id int64) (User, error)
```
