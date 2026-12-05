---
id: pydantic/field-validator
title: "Pydantic 2 validators use `@field_validator` and `@model_validator`."
severity: high
versions: "2+"
applies: "*.py"
check: '^\s*@(root_validator|validator)\b'
check-if: '\bpydantic\b'
skill: framework-guide
source: "Pydantic, migration guide to v2"
url: https://docs.pydantic.dev/latest/migration/
since: 0.3.0
---

## Why

`@validator` and `@root_validator` are deprecated in v2 and behave differently.

## Fix

Write `@field_validator('name')` as a classmethod and `@model_validator(mode='after')` (or `'before'`).

## Examples

```python
# bad
@validator('name')
def strip(cls, v): ...
# good
@field_validator('name')
@classmethod
def strip(cls, v): ...
```
