---
id: rails/no-string-sql
title: "Never put request values into an SQL string; pass them as hash or placeholder conditions."
severity: critical
versions: "7.0+"
applies: "app/**/*.rb, config/**/*.rb, lib/**/*.rb"
check: '\.(where|order|find_by_sql|pluck|joins|group|having)\(\s*"[^"]*#\{'
skill: framework-guide
source: "Rails guides: Active Record query interface"
url: https://guides.rubyonrails.org/active_record_querying.html
since: 0.3.0
---

## Why

A condition built with string interpolation, such as `where("title LIKE '%#{params[:title]}%'")`, is open to SQL injection; the Rails guides call it not safe.

## Fix

Use hash conditions (`where(title: value)`) or placeholders (`where("title LIKE ?", "%#{Book.sanitize_sql_like(value)}%")`); the same holds for `order`, `pluck` and `find_by_sql`.

## Examples

```ruby
# bad
Book.where("title LIKE '%#{params[:title]}%'")
# good
Book.where("title LIKE ?", "%#{Book.sanitize_sql_like(params[:title])}%")
```
