---
id: angular/signal-inputs
title: "New components take `input()`, `output()` and `model()` instead of `@Input` and `@Output`, one style per component."
severity: low
versions: "17.1+"
applies: "*.ts, *.html"
review-only: "`@Input` and `@Output` still work; only new code is asked to use the new one, which a line cannot tell apart."
skill: framework-guide
source: "Angular, components"
url: https://angular.dev/guide/components
since: 0.3.0
---

## Why

The signal-based functions arrived in 17.1; mixing both styles in one component makes change detection harder to follow.

## Fix

Use the functions in new components and keep the decorators in old ones until they are migrated.

## Examples

```ts
// bad
@Input() name = ''
// good
name = input('')
```
