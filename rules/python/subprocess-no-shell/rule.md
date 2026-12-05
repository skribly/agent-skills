---
id: python/subprocess-no-shell
title: "`subprocess` runs commands as an argument list, never with `shell=True` around outside input."
severity: critical
applies: "*.py"
check: '\bshell\s*=\s*True\b'
check-if: '\bsubprocess\b'
skill: security-audit
source: "Python docs, subprocess security considerations"
url: https://docs.python.org/3/library/subprocess.html#security-considerations
since: 0.3.0
---

## Why

With `shell=True` the string goes to the system shell, so `;`, `|` or `$(...)` in a file name or form value run their own commands (shell injection).

## Fix

Pass a list (`["convert", path, out]`) and keep the default `shell=False`. When a shell is unavoidable, quote each value with `shlex.quote()`.

## Examples

```python
# bad
subprocess.run(f"convert {upload} out.png", shell=True)
# good
subprocess.run(["convert", upload, "out.png"], check=True)
```
