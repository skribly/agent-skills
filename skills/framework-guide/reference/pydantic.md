# Pydantic: rules

Generated from `rules/pydantic/` by `agent-skills manifest --write`; change the rule files, not this one.

- **pydantic/field-validator** (high, 2+): Pydantic 2 validators use `@field_validator` and `@model_validator`. Fix: Write `@field_validator('name')` as a classmethod and `@model_validator(mode='after')` (or `'before'`). [source](https://docs.pydantic.dev/latest/migration/)
- **pydantic/model-config** (high, 2+): Pydantic 2 models configure with `model_config = ConfigDict(...)`. Fix: Set `model_config = ConfigDict(from_attributes=True, ...)`. [source](https://docs.pydantic.dev/latest/migration/)
- **pydantic/model-dump** (high, 2+): Pydantic 2 code calls `model_dump`, `model_dump_json`, `model_validate` and `model_validate_json`. Fix: `.dict()` becomes `.model_dump()`, `.json()` becomes `.model_dump_json()`, `parse_obj` becomes `model_validate` and `parse_raw` becomes `model_validate_json`. [source](https://docs.pydantic.dev/latest/migration/)
- **pydantic/settings-package** (medium, 2+): Pydantic 2 settings import `BaseSettings` from `pydantic_settings`. Fix: Add `pydantic-settings` to the dependencies and change the import. [source](https://docs.pydantic.dev/latest/migration/)
