---
id: flutter/widget-state
title: "Use WidgetState and WidgetStateProperty, not the deprecated MaterialState names."
severity: low
versions: "3.22+"
applies: "lib/**/*.dart"
check: '\bMaterialState(Property|Color|MouseCursor|BorderSide|OutlinedBorder|TextStyle)?\b'
skill: framework-guide
source: "Flutter breaking changes: MaterialState renamed to WidgetState"
url: https://docs.flutter.dev/release/breaking-changes/material-state
since: 0.3.0
---

## Why

Flutter 3.22 renamed MaterialState to WidgetState (and MaterialStateProperty to WidgetStateProperty, MaterialStateColor to WidgetStateColor and so on) so the state API is not tied to Material; the old names are deprecated.

## Fix

Rename each `MaterialState*` symbol to its `WidgetState*` counterpart; `dart fix --apply` makes the change.

## Examples

```dart
// bad
MaterialStateProperty.resolveWith((states) => states.contains(MaterialState.pressed) ? pressed : idle)
// good
WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.pressed) ? pressed : idle)
```
