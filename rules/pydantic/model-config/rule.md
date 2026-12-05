---
id: pydantic/model-config
title: "Pydantic 2 models configure with `model_config = ConfigDict(...)`."
severity: high
versions: "2+"
applies: "*.py"
check: '^\s*class\s+Config\s*:'
check-if: '\bpydantic\b'
skill: framework-guide
source: "Pydantic, migration guide to v2"
url: https://docs.pydantic.dev/latest/migration/
since: 0.3.0
---

## Why

The inner `class Config` is deprecated in v2 and some keys are renamed, such as `orm_mode` to `from_attributes`.

## Fix

Set `model_config = ConfigDict(from_attributes=True, ...)`.

## Examples

```python
# bad
class Config:
    orm_mode = True
# good
model_config = ConfigDict(from_attributes=True)
```
