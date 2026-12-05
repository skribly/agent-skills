---
id: dotnet/no-blocking-async
title: "Await tasks; never block on them with .Result, .Wait() or GetAwaiter().GetResult()."
severity: high
versions: "6+"
applies: "*.cs"
check: 'Async\([^()]*\)\.(Result\b|Wait\(\)|GetAwaiter\(\)\.GetResult\(\))'
skill: framework-guide
source: "ASP.NET Core best practices"
url: https://learn.microsoft.com/en-us/aspnet/core/fundamentals/best-practices
since: 0.3.0
---

## Why

ASP.NET Core serves many requests on a small thread pool; blocking on an async call holds a thread while it waits, and many such calls starve the pool and slow every response. The ASP.NET Core best practices say not to call Task.Wait or Task.Result.

## Fix

Make the calling method `async Task` and `await` the call, all the way up to the controller or endpoint; do not wrap synchronous work in `Task.Run` just to await it.

## Examples

```csharp
// bad
var user = _client.GetUserAsync(id).Result;
// good
var user = await _client.GetUserAsync(id);
```
