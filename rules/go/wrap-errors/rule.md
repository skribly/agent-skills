---
id: go/wrap-errors
title: "Errors are wrapped with `%w` and compared with `errors.Is` or `errors.As`, never by their text."
severity: medium
applies: "*.go"
check: '\bfmt\.Errorf\(.*%v.*\berr\)|\berr\.Error\(\)\s*[!=]='
skill: backend-tests
source: "The Go Blog, working with errors in Go 1.13"
url: https://go.dev/blog/go1.13-errors
since: 0.3.0
---

## Why

`%v` turns the cause into plain text, so callers can no longer tell `sql.ErrNoRows` from any other failure, and string comparison breaks when a message changes.

## Fix

Add context with `fmt.Errorf("load user %d: %w", id, err)` and test with `errors.Is(err, sql.ErrNoRows)` or `errors.As(err, &target)`.

## Examples

```go
// bad
return fmt.Errorf("load user: %v", err)
if err.Error() == "sql: no rows in result set" {}
// good
return fmt.Errorf("load user %d: %w", id, err)
if errors.Is(err, sql.ErrNoRows) {}
```
