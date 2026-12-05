---
id: pydantic/settings-package
title: "Pydantic 2 settings import `BaseSettings` from `pydantic_settings`."
severity: medium
versions: "2+"
applies: "*.py"
check: 'from pydantic import[^#]*\bBaseSettings\b'
skill: framework-guide
source: "Pydantic, migration guide to v2"
url: https://docs.pydantic.dev/latest/migration/
since: 0.3.0
---

## Why

`BaseSettings` moved to the separate `pydantic-settings` package in v2.

## Fix

Add `pydantic-settings` to the dependencies and change the import.

## Examples

```python
# bad
from pydantic import BaseSettings
# good
from pydantic_settings import BaseSettings
```
