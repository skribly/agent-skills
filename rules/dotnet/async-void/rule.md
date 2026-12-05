---
id: dotnet/async-void
title: "Return Task from async methods; use async void only for event handlers."
severity: medium
versions: "6+"
applies: "*.cs"
check: '\basync\s+void\s+\w+\s*\((?!\s*object\s)'
skill: framework-guide
source: "C# asynchronous programming scenarios"
url: https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/async-scenarios
since: 0.3.0
---

## Why

An exception thrown in an async void method cannot be caught by the caller and can crash the process, and the caller cannot await it or know when it ends.

## Fix

Change the signature to `async Task` (or `async Task<T>`) and await it at the call site; keep `async void` only where an event handler signature demands it, and catch exceptions inside it.

## Examples

```csharp
// bad
public async void SaveAsync(Order order) => await _db.SaveChangesAsync();
// good
public async Task SaveAsync(Order order) => await _db.SaveChangesAsync();
```
