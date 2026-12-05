---
id: vue/model-props
title: "`v-model` on a component uses `modelValue` and `update:modelValue`."
severity: high
versions: "3+"
applies: "*.vue, *.js, *.ts"
review-only: "A component may take `value` or emit `input` for its own reasons; only its use with `v-model` tells."
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

Vue 3 changed the default prop and event of `v-model` from `value` and `input`, so the old pair never syncs.

## Fix

Declare `modelValue` and emit `update:modelValue`; several models use `v-model:title` with `title` and `update:title`.

## Examples

```js
// bad
props: ['value'], emits: ['input']
// good
props: ['modelValue'], emits: ['update:modelValue']
```
