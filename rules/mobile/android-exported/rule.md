---
id: mobile/android-exported
title: "Every Android activity, service or receiver with an intent filter sets `android:exported` explicitly."
severity: high
applies: "AndroidManifest.xml"
review-only: "The bad case is a missing attribute on an element that spans several lines."
skill: security-audit
source: "Android 12 behavior changes, safer component exporting"
url: https://developer.android.com/about/versions/12/behavior-changes-12#exported
since: 0.3.0
---

## Why

Apps that target Android 12 or higher fail to install when such a component leaves `android:exported` out, and an exported component can be started by any app.

## Fix

Set `android:exported="false"` unless other apps must start it (the launcher activity, deep links); then `true`, and check the incoming intent.

## Examples

```xml
<!-- bad -->
<activity android:name=".ShareActivity">
  <intent-filter>...</intent-filter>
</activity>
<!-- good -->
<activity android:name=".ShareActivity" android:exported="false">
  <intent-filter>...</intent-filter>
</activity>
```
