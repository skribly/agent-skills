---
id: angular/standalone-default
title: "Angular 19 components are standalone without `standalone: true`; an NgModule-declared one says `standalone: false`."
severity: medium
versions: "19+"
applies: "*.ts, *.html"
check: '\bstandalone:\s*true\b'
skill: framework-guide
source: "Angular, components"
url: https://angular.dev/guide/components
since: 0.3.0
---

## Why

From 19 components, directives and pipes are standalone by default, so the flag is noise and a module declaration needs the opposite.

## Fix

Drop `standalone: true`; mark the ones still declared in an NgModule with `standalone: false`.

## Examples

```ts
// bad
@Component({ standalone: true, selector: 'app-card' })
// good
@Component({ selector: 'app-card' })
```
