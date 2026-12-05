# PHP: rules

Generated from `rules/php/` by `agent-skills manifest --write`; change the rule files, not this one.

- **php/explicit-nullable** (medium, 8.4+): A PHP 8.4 parameter with a `null` default declares its type as nullable (`?T` or `T|null`). Fix: Write `?T $x = null` or `T|null $x = null`; when a required parameter follows, drop the default as well (`?T $x`). [source](https://www.php.net/manual/en/migration84.deprecated.php)
- **php/no-user-error** (low, 8.4+): PHP 8.4 code throws an exception instead of calling `trigger_error()` with `E_USER_ERROR`. Fix: Throw a suitable exception, or call `exit()` when ending the process is really the intent. [source](https://www.php.net/manual/en/migration84.deprecated.php)
