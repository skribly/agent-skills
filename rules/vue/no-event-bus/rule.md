---
id: vue/no-event-bus
title: "Components talk through props, emits, provide and inject or a store, not an event bus."
severity: medium
versions: "3+"
applies: "*.vue, *.js, *.ts"
check: '\$(on|off|once)\('
check-if: '\bfrom\s+["'']vue["'']|<script\b'
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

`$on`, `$off` and `$once` are removed from the instance in Vue 3.

## Fix

Use props and emits, provide and inject, or a small store; a tiny emitter library is a last resort.

## Examples

```js
// bad
bus.$on('saved', reload)
// good
emit('saved') // the parent listens with @saved
```
