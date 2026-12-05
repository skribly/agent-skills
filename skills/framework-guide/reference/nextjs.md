# Next.js: rules

Generated from `rules/nextjs/` by `agent-skills manifest --write`; change the rule files, not this one.

- **nextjs/async-request-apis** (high, 15+): `params`, `searchParams`, `cookies()`, `headers()` and `draftMode()` are awaited before use. Fix: `await params` (and `searchParams`) in pages, layouts and route handlers, and `await cookies()`, `await headers()`, `await draftMode()`. [source](https://nextjs.org/docs/app/guides/upgrading/version-15)
- **nextjs/proxy-file** (high, 16+): A Next.js 16 project writes `proxy.ts` exporting `proxy`, not a new `middleware.ts`. Fix: Put the logic in `proxy.ts` at the same place and export a function named `proxy`. [source](https://nextjs.org/docs/app/guides/upgrading/version-16)
- **nextjs/fetch-not-cached** (medium, 15+): Code does not assume `fetch` or a `GET` route handler is cached; it opts in when it needs a cache. Fix: Opt in with `fetch(url, { cache: 'force-cache' })` or the route's caching config where a cached answer is wanted. [source](https://nextjs.org/docs/app/guides/upgrading/version-15)
- **nextjs/node-version** (medium, 16+): Next.js 16 runs on Node.js 20.9 or newer with TypeScript 5.1 or newer. Fix: Raise `engines`, `.nvmrc`, the Docker base image and the CI Node version together. [source](https://nextjs.org/docs/app/guides/upgrading/version-16)
- **nextjs/no-next-lint** (low, 16+): A Next.js 16 project runs the ESLint CLI, not `next lint`. Fix: Call `eslint .` in the `lint` script. [source](https://nextjs.org/docs/app/guides/upgrading/version-16)
- **nextjs/remote-images** (low, 14+): Remote images are allowed with `images.remotePatterns`, not `images.domains`. Fix: List each source as a pattern with protocol, hostname and, where you can, the path. [source](https://nextjs.org/docs/app/guides/upgrading/version-15)
