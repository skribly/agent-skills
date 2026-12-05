---
id: flutter/color-with-values
title: "Use Color.withValues(alpha: ...), not the deprecated withOpacity and opacity."
severity: low
versions: "3.27+"
applies: "lib/**/*.dart"
check: '\.withOpacity\('
skill: framework-guide
source: "Flutter breaking changes: wide gamut Color"
url: https://docs.flutter.dev/release/breaking-changes/wide-gamut-framework
since: 0.3.0
---

## Why

Flutter 3.27 moved Color to floating-point components for wide gamut colours and deprecated the opacity helpers; `withOpacity` rounds the alpha to 8 bits and triggers deprecation warnings.

## Fix

Replace `color.withOpacity(x)` with `color.withValues(alpha: x)` and `color.opacity` with `color.a`; `red`, `green` and `blue` become `r`, `g` and `b` (0.0 to 1.0).

## Examples

```dart
// bad
Colors.black.withOpacity(0.5)
// good
Colors.black.withValues(alpha: 0.5)
```
