---
id: spring/jakarta-namespace
title: "Import jakarta.* (servlet, persistence, validation), not javax.*, on Spring Boot 3."
severity: critical
versions: "3.0+"
applies: "*.java, *.kt, pom.xml, build.gradle*"
check: '^\s*import\s+javax\.(servlet|persistence|validation|ws\.rs|inject)\.|^\s*import\s+javax\.transaction\.(?!xa\.)'
skill: framework-guide
source: "Spring Boot 3.0 migration guide"
url: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide
since: 0.3.0
---

## Why

Spring Boot 3.0 moves to Jakarta EE, which uses `jakarta` packages instead of `javax`; `javax.servlet` or `javax.persistence` imports no longer compile or are silently ignored, and old `javax` artifacts must not stay on the classpath. Spring Boot 3.0 also requires Java 17.

## Fix

Change the imports (`javax.persistence.Entity` to `jakarta.persistence.Entity`, `javax.servlet` to `jakarta.servlet`, `javax.validation` to `jakarta.validation`) and the dependency coordinates (`jakarta.servlet:jakarta.servlet-api`). Keep `javax.sql` and `javax.crypto`: they are part of the JDK.

## Examples

```java
// bad
import javax.persistence.Entity;
// good
import jakarta.persistence.Entity;
```
