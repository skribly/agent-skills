# Vue: rules

Generated from `rules/vue/` by `agent-skills manifest --write`; change the rule files, not this one.

- **vue/create-app** (high, 3+): A Vue 3 app is created with `createApp(App).mount()`, not `new Vue()`. Fix: Create the app, register plugins on it with `app.use()`, then mount. [source](https://v3-migration.vuejs.org/breaking-changes/)
- **vue/model-props** (high, 3+): `v-model` on a component uses `modelValue` and `update:modelValue`. Fix: Declare `modelValue` and emit `update:modelValue`; several models use `v-model:title` with `title` and `update:title`. [source](https://v3-migration.vuejs.org/breaking-changes/)
- **vue/if-before-for** (medium, 3+): `v-if` and `v-for` are never on the same element. Fix: Move the `v-for` to a wrapping `<template>`, or filter the list in a computed value. [source](https://v3-migration.vuejs.org/breaking-changes/)
- **vue/no-event-bus** (medium, 3+): Components talk through props, emits, provide and inject or a store, not an event bus. Fix: Use props and emits, provide and inject, or a small store; a tiny emitter library is a last resort. [source](https://v3-migration.vuejs.org/breaking-changes/)
- **vue/no-filters** (medium, 3+): Templates format values with methods or computed values, not filters. Fix: Call a method or use a computed value in the template. [source](https://v3-migration.vuejs.org/breaking-changes/)
- **vue/listeners-in-attrs** (low, 3+): Listeners are read from `$attrs` and emitted events are declared in `emits`. Fix: Pass `$attrs` through and list the events the component emits in `emits`. [source](https://v3-migration.vuejs.org/breaking-changes/)
