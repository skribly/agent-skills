---
id: python/mutable-default-argument
title: "A function never uses a list, dict or set literal as a default argument value."
severity: high
applies: "*.py"
check: '\bdef \w+\([^)]*=\s*(\[\]|\{\}|set\(\))'
skill: backend-tests
source: "Python reference, function definitions"
url: https://docs.python.org/3/reference/compound_stmts.html#function-definitions
since: 0.3.0
---

## Why

Default values are evaluated once, when the function is defined. A mutable default is shared by every call, so items added in one call show up in the next.

## Fix

Default to `None` and create the object inside the function. For dataclasses use `field(default_factory=list)`.

## Examples

```python
# bad
def add_tag(tag, tags=[]):
    tags.append(tag)
    return tags
# good
def add_tag(tag, tags=None):
    tags = [] if tags is None else tags
    tags.append(tag)
    return tags
```
