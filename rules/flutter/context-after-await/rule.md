---
id: flutter/context-after-await
title: "Check mounted before using a BuildContext after an await."
severity: high
versions: "3.7+"
applies: "lib/**/*.dart"
review-only: "The `await` and the later use of `context` are on different lines."
skill: framework-guide
source: "Dart lint: use_build_context_synchronously"
url: https://dart.dev/tools/linter-rules/use_build_context_synchronously
since: 0.3.0
---

## Why

After an asynchronous gap the widget may be gone; using its context then (Navigator, ScaffoldMessenger, Theme) crashes in ways that are hard to trace. The `use_build_context_synchronously` lint reports it.

## Fix

After each `await`, return early with `if (!mounted) return;` inside a State, or `if (!context.mounted) return;` for any other context; turn on the `use_build_context_synchronously` lint.

## Examples

```dart
// bad
await save();
Navigator.of(context).pop();
// good
await save();
if (!mounted) return;
Navigator.of(context).pop();
```
