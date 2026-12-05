---
id: flutter/pop-scope
title: "Use PopScope with canPop, not the deprecated WillPopScope."
severity: medium
versions: "3.16+"
applies: "lib/**/*.dart"
check: '\bWillPopScope\('
skill: framework-guide
source: "Flutter breaking changes: Android predictive back"
url: https://docs.flutter.dev/release/breaking-changes/android-predictive-back
since: 0.3.0
---

## Why

Flutter 3.16 replaced WillPopScope with PopScope for the Android predictive back gesture: the app must say in advance whether a pop is allowed, which an async `onWillPop` callback cannot do.

## Fix

Wrap the route in `PopScope(canPop: ..., onPopInvokedWithResult: (didPop, result) { ... })` (`onPopInvoked` before 3.24); to confirm leaving, set `canPop: false`, show the dialog when `didPop` is false and call `Navigator.pop` yourself.

## Examples

```dart
// bad
WillPopScope(
  onWillPop: () async => !hasChanges,
  child: form,
)
// good
PopScope(
  canPop: !hasChanges,
  onPopInvokedWithResult: (didPop, result) {
    if (!didPop) confirmLeave(context);
  },
  child: form,
)
```
