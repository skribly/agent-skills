---
id: dotnet/httpclient-factory
title: "Do not create a new HttpClient per request; use IHttpClientFactory or one long-lived client."
severity: high
versions: "6+"
applies: "*.cs"
check: '\busing\s+(var\s+\w+\s*=\s*)?new\s+HttpClient\('
skill: framework-guide
source: ".NET HttpClient guidelines"
url: https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient-guidelines
since: 0.3.0
---

## Why

Each new HttpClient with its own handler opens new connections, and disposing it per request can exhaust sockets; a single static client never sees DNS changes. IHttpClientFactory pools and recycles the handlers.

## Fix

Register the client with `builder.Services.AddHttpClient<GitHubClient>()` and take `HttpClient` in the constructor of the typed client; outside dependency injection, use one static `HttpClient` with `SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(2) }`.

## Examples

```csharp
// bad
using var client = new HttpClient();
var body = await client.GetStringAsync(url);
// good
public class GitHubClient(HttpClient client)
{
    public Task<string> GetAsync(string url) => client.GetStringAsync(url);
}
```
