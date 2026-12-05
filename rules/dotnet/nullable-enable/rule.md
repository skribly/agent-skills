---
id: dotnet/nullable-enable
title: "Turn on nullable reference types with <Nullable>enable</Nullable> in the project."
severity: medium
versions: "6+"
applies: "*.csproj, Directory.Build.props"
review-only: "The bad case is a missing `<Nullable>` element, which can also come from `Directory.Build.props`."
skill: framework-guide
source: "C# nullable reference types"
url: https://learn.microsoft.com/en-us/dotnet/csharp/nullable-references
since: 0.3.0
---

## Why

With the nullable context on, the compiler warns where a null can reach code that does not expect it, so null reference exceptions are found at build time. Recent templates enable it; older projects often miss the line.

## Fix

Add `<Nullable>enable</Nullable>` to the `<PropertyGroup>` of the project file (or `Directory.Build.props`), then fix the warnings or annotate with `?`; do not silence them with `!` everywhere.

## Examples

```xml
<!-- bad -->
<PropertyGroup>
  <TargetFramework>net8.0</TargetFramework>
</PropertyGroup>
<!-- good -->
<PropertyGroup>
  <TargetFramework>net8.0</TargetFramework>
  <Nullable>enable</Nullable>
</PropertyGroup>
```
