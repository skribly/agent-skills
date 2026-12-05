---
id: vue/listeners-in-attrs
title: "Listeners are read from `$attrs` and emitted events are declared in `emits`."
severity: low
versions: "3+"
applies: "*.vue, *.js, *.ts"
check: '\$listeners\b'
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

`$listeners` is removed and merged into `$attrs` in Vue 3.

## Fix

Pass `$attrs` through and list the events the component emits in `emits`.

## Examples

```vue
<!-- bad -->
<input v-bind="$attrs" v-on="$listeners" />
<!-- good -->
<input v-bind="$attrs" />
```
