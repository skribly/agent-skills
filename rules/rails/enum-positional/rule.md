---
id: rails/enum-positional
title: "Define enums with the positional form, enum :status, [...], not keyword arguments."
severity: high
versions: "7.0+"
applies: "app/**/*.rb, config/**/*.rb, lib/**/*.rb"
check: '^\s*enum\s+\w+:\s'
skill: framework-guide
source: "Rails 8.0 release notes"
url: https://guides.rubyonrails.org/8_0_release_notes.html
since: 0.3.0
---

## Why

Defining an enum with keyword arguments (`enum status: [...]`) was deprecated and is removed in Rails 8.0, so the old form stops the model from loading after an upgrade. The positional form works from Rails 7.0.

## Fix

Write `enum :status, [:draft, :published]` or `enum :status, { draft: 0, published: 1 }`; options such as `prefix: true` follow as keywords.

## Examples

```ruby
# bad
enum status: [:draft, :published], _prefix: true
# good
enum :status, [:draft, :published], prefix: true
```
