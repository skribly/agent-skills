# Angular: rules

Generated from `rules/angular/` by `agent-skills manifest --write`; change the rule files, not this one.

- **angular/control-flow** (medium, 17+): Templates use `@if`, `@for` with `track` and `@switch`, not `*ngIf`, `*ngFor` and `ngSwitch`. Fix: Write the blocks, give `@for` a `track` expression, and migrate old templates with `ng generate @angular/core:control-flow`. [source](https://angular.dev/reference/migrations/control-flow)
- **angular/standalone-default** (medium, 19+): Angular 19 components are standalone without `standalone: true`; an NgModule-declared one says `standalone: false`. Fix: Drop `standalone: true`; mark the ones still declared in an NgModule with `standalone: false`. [source](https://angular.dev/guide/components)
- **angular/signal-inputs** (low, 17.1+): New components take `input()`, `output()` and `model()` instead of `@Input` and `@Output`, one style per component. Fix: Use the functions in new components and keep the decorators in old ones until they are migrated. [source](https://angular.dev/guide/components)
