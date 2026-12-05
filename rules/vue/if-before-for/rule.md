---
id: vue/if-before-for
title: "`v-if` and `v-for` are never on the same element."
severity: medium
versions: "3+"
applies: "*.vue, *.js, *.ts"
check: '<[^>]*\bv-for=[^>]*\bv-if=|<[^>]*\bv-if=[^>]*\bv-for='
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

In Vue 3 `v-if` runs before `v-for` on one element, so the condition cannot read the loop variable.

## Fix

Move the `v-for` to a wrapping `<template>`, or filter the list in a computed value.

## Examples

```vue
<!-- bad -->
<li v-for="u in users" v-if="u.active">{{ u.name }}</li>
<!-- good -->
<template v-for="u in users" :key="u.id">
  <li v-if="u.active">{{ u.name }}</li>
</template>
```
