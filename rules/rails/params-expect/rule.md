---
id: rails/params-expect
title: "Read strong parameters with params.expect, not params.require(...).permit(...)."
severity: medium
versions: "8.0+"
applies: "app/**/*.rb, config/**/*.rb, lib/**/*.rb"
check: '\bparams\.require\('
skill: framework-guide
source: "Rails 8.0 release notes"
url: https://guides.rubyonrails.org/8_0_release_notes.html
since: 0.3.0
---

## Why

Rails 8.0 adds `params.expect`, which requires and permits in one call and checks the shape of the input. A client that sends a string where a hash is expected gets a 400 from `expect`, while `require(...).permit(...)` can fail with an unhandled error.

## Fix

Replace `params.require(:user).permit(:name, :email)` with `params.expect(user: [:name, :email])`; an array of records is `params.expect(posts: [[:title]])`.

## Examples

```ruby
# bad
params.require(:user).permit(:name, :email)
# good
params.expect(user: [:name, :email])
```
