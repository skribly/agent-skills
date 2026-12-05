---
id: pydantic/model-dump
title: "Pydantic 2 code calls `model_dump`, `model_dump_json`, `model_validate` and `model_validate_json`."
severity: high
versions: "2+"
applies: "*.py"
check: '\.(parse_obj|parse_raw|parse_file)\('
check-if: '\bpydantic\b'
skill: framework-guide
source: "Pydantic, migration guide to v2"
url: https://docs.pydantic.dev/latest/migration/
since: 0.3.0
---

## Why

`.dict()`, `.json()`, `parse_obj` and `parse_raw` are deprecated in v2.

## Fix

`.dict()` becomes `.model_dump()`, `.json()` becomes `.model_dump_json()`, `parse_obj` becomes `model_validate` and `parse_raw` becomes `model_validate_json`.

## Examples

```python
# bad
data = user.dict()
user = User.parse_obj(payload)
# good
data = user.model_dump()
user = User.model_validate(payload)
```
