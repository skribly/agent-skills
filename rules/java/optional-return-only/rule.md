---
id: java/optional-return-only
title: "`Optional` is a return type only, never a field, a parameter or a collection element."
severity: low
applies: "*.java"
check: '^\s*(private|protected|public)\s+(final\s+)?Optional<[^>]+>\s+\w+\s*[;=]'
source: "Java SE 21 API, java.util.Optional"
url: https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Optional.html
since: 0.3.0
---

## Why

The API note says `Optional` is meant for method return types where "no result" must be clear. As a field it is not serializable and can itself be `null`.

## Fix

Keep fields nullable (or give them a default) and return `Optional.ofNullable(field)` from the getter; overload a method instead of taking an `Optional` parameter.

## Examples

```java
// bad
private Optional<String> nickname;
// good
private String nickname;
public Optional<String> nickname() { return Optional.ofNullable(nickname); }
```
