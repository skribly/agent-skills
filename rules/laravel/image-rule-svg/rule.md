---
id: laravel/image-rule-svg
title: "Laravel 12 code does not count on the `image` rule accepting SVG; an upload that must take SVG says so explicitly."
severity: medium
versions: "12+"
applies: "*.php"
review-only: "Whether an upload must take SVG is a product decision no line shows."
skill: framework-guide
source: "Laravel 12, upgrade guide"
url: https://laravel.com/docs/12.x/upgrade
since: 0.4.0
---

## Why

From 12 the `image` validation rule refuses SVG unless it is allowed, so an upload form that took SVG logos before now fails validation; an SVG can carry script, so allowing it is a deliberate choice.

## Fix

Use `image:allow_svg` or `File::image(allowSvg: true)` only where SVG is needed, and serve those files so their scripts cannot run (sanitised, or with a strict content type and CSP).

## Examples

```php
// bad: expects SVG logos to pass
'logo' => 'required|image',
// good
'logo' => ['required', File::image(allowSvg: true)],
```
