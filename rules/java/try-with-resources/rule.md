---
id: java/try-with-resources
title: "Every stream, reader, connection or statement is opened in a try-with-resources block."
severity: high
applies: "*.java, *.kt"
review-only: "Whether a resource is closed on every path depends on the block around it."
skill: backend-tests
source: "The Java Tutorials, the try-with-resources statement"
url: https://docs.oracle.com/javase/tutorial/essential/exceptions/tryResourceClose.html
since: 0.3.0
---

## Why

A resource closed by hand leaks when an exception is thrown before `close()`: file handles and pool connections run out under load.

## Fix

Declare each `AutoCloseable` in `try (...)`; it is closed in reverse order even when the body throws. In Kotlin use `.use { }`.

## Examples

```java
// bad
Connection c = ds.getConnection();
PreparedStatement ps = c.prepareStatement(sql);
ps.executeUpdate();
c.close();
// good
try (Connection c = ds.getConnection(); PreparedStatement ps = c.prepareStatement(sql)) {
  ps.executeUpdate();
}
```
