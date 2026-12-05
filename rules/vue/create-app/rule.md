---
id: vue/create-app
title: "A Vue 3 app is created with `createApp(App).mount()`, not `new Vue()`."
severity: high
versions: "3+"
applies: "*.vue, *.js, *.ts"
check: '\bnew\s+Vue\('
skill: framework-guide
source: "Vue 3 migration guide, breaking changes"
url: https://v3-migration.vuejs.org/breaking-changes/
since: 0.3.0
---

## Why

The global `new Vue()` constructor is gone in Vue 3; plugins and global components belong to an app instance.

## Fix

Create the app, register plugins on it with `app.use()`, then mount.

## Examples

```js
// bad
new Vue({ render: (h) => h(App) }).$mount('#app')
// good
createApp(App).use(router).mount('#app')
```
