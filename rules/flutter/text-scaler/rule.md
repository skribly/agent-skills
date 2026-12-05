---
id: flutter/text-scaler
title: "Use TextScaler (textScaler, MediaQuery.textScalerOf), not the deprecated textScaleFactor."
severity: medium
versions: "3.16+"
applies: "lib/**/*.dart"
check: '\btextScaleFactor\b'
skill: framework-guide
source: "Flutter breaking changes: textScaleFactor deprecated"
url: https://docs.flutter.dev/release/breaking-changes/deprecate-textscalefactor
since: 0.3.0
---

## Why

Flutter 3.16 replaced the `double textScaleFactor` with `TextScaler` to prepare for nonlinear text scaling on Android 14; code that multiplies font sizes by the factor gets the wrong size when scaling is nonlinear, and the old API will be removed.

## Fix

Read `MediaQuery.textScalerOf(context)` and call `scaler.scale(fontSize)`; pass `textScaler: TextScaler.linear(x)` to `Text` and `RichText` instead of `textScaleFactor: x`.

## Examples

```dart
// bad
final size = 14 * MediaQuery.of(context).textScaleFactor;
// good
final size = MediaQuery.textScalerOf(context).scale(14);
```
