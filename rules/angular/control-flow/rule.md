---
id: angular/control-flow
title: "Templates use `@if`, `@for` with `track` and `@switch`, not `*ngIf`, `*ngFor` and `ngSwitch`."
severity: medium
versions: "17+"
applies: "*.ts, *.html"
check: '\*ng(If|For|Switch\w*)\b|\[ngSwitch\]'
skill: framework-guide
source: "Angular, control flow migration"
url: https://angular.dev/reference/migrations/control-flow
since: 0.3.0
---

## Why

The built-in control flow arrived in 17 and the structural directives are deprecated in 20.

## Fix

Write the blocks, give `@for` a `track` expression, and migrate old templates with `ng generate @angular/core:control-flow`.

## Examples

```html
<!-- bad -->
<li *ngFor="let item of items">{{ item.name }}</li>
<!-- good -->
@for (item of items; track item.id) {
  <li>{{ item.name }}</li>
}
```
