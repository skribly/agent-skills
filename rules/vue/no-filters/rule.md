---
id: vue/no-filters
title: "Templates format values with methods or computed values, not filters."
severity: medium
versions: "3+"
applies: "*.vue"
check: '\{\{[^}]*[^|]\|\s*[A-Za-z_]\w*\s*(\([^)]*\))?\s*\}\}'
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

Filters (`{{ value | currency }}`) are removed in Vue 3.

## Fix

Call a method or use a computed value in the template.

## Examples

```vue
<!-- bad -->
<p>{{ price | currency }}</p>
<!-- good -->
<p>{{ formatCurrency(price) }}</p>
```
