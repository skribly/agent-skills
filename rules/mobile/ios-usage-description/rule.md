---
id: mobile/ios-usage-description
title: "An iOS app that reads the camera, microphone, photos or location has the matching purpose string in Info.plist."
severity: critical
applies: "Info.plist, app.json, app.config.*"
review-only: "The bad case is a missing purpose string, and the use of the camera or location is in the code."
skill: security-audit
source: "Apple Developer, NSCameraUsageDescription"
url: https://developer.apple.com/documentation/bundleresources/information-property-list/nscamerausagedescription
since: 0.3.0
---

## Why

Without the key the app exits as soon as it asks for that access, and App Review rejects a vague purpose string.

## Fix

Add the key (`NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSLocationWhenInUseUsageDescription`) with one sentence on why the app needs it; in Expo set it under `ios.infoPlist`.

## Examples

```xml
<!-- bad: camera used, key missing -->
<!-- good -->
<key>NSCameraUsageDescription</key>
<string>Scan the receipt to add it to your expenses.</string>
```
