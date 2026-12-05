# Web Vitals fixes by cause and stack

## Generic (any stack)

| Problem | Fix |
|---|---|
| LCP image discovered late | `<img fetchpriority="high">` (never `loading="lazy"` on the LCP image), `<link rel="preload" as="image" imagesrcset=...>` |
| Big images | responsive `srcset`/`sizes`, AVIF/WebP, real dimensions, compress at build time |
| Render-blocking CSS | inline critical CSS, load the rest with `media` swap or split per route; remove unused CSS |
| Render-blocking JS | `defer` or `type="module"`, move to the end of `body`, lazy-load non-critical widgets |
| Web fonts | `font-display: swap` (or `optional`), preload 1-2 critical WOFF2 files, subset, `size-adjust` fallback to avoid CLS |
| CLS from media | `width`/`height` or `aspect-ratio` on images, iframes, videos; reserve space for ads, embeds, cookie bars |
| CLS from late content | render banners in reserved slots, use `transform` animations, not `top`/`height` |
| Long tasks / INP | split work (`await scheduler.yield()` or `setTimeout` chunks), debounce input handlers, move work to a Web Worker, avoid layout thrashing |
| Third parties | load after interaction or `requestIdleCallback`, facades for chat widgets and video embeds, self-host critical scripts |
| Slow TTFB | page/fragment caching, CDN, fewer DB queries (`perf-backend` skill), compression (Brotli/gzip) |
| Caching | long `Cache-Control: max-age=31536000, immutable` for hashed assets, short for HTML |

## Next.js

- Images: `next/image` with `priority` on the LCP image and correct `sizes`; configure `images.formats: ['image/avif', 'image/webp']`.
- Fonts: `next/font` (self-hosted, no layout shift).
- JS: Server Components by default; `'use client'` only on interactive leaves; `next/dynamic` with `ssr: false` for heavy client-only widgets; `@next/bundle-analyzer` to find big chunks.
- Third parties: `next/script` with `strategy="lazyOnload"` or `afterInteractive`.
- Data: static or ISR (`revalidate`) for pages that do not need per-request data.

## Vite (React, Vue, Svelte)

- Code splitting: route-level `import()`; `build.rollupOptions.output.manualChunks` for large vendors; check with `rollup-plugin-visualizer`.
- Assets: `vite-imagetools` or build-time compression; `build.cssCodeSplit` (on by default).
- Preload: `<link rel="modulepreload">` is automatic for entry chunks; add `rel="preload"` for the LCP image and fonts in `index.html`.
- Serve compressed (`vite-plugin-compression` or the web server) and cache hashed `assets/*` forever.
- SPA LCP is often late because content waits for JS: consider SSR/SSG (Nuxt, SvelteKit, vite-ssg) for landing pages.

## Django

- Static files: `ManifestStaticFilesStorage` (hashed names) plus WhiteNoise with compression and far-future caching (`whitenoise.storage.CompressedManifestStaticFilesStorage`).
- TTFB: `select_related`/`prefetch_related`, template fragment caching (`{% cache %}`), `cache_page` for anonymous pages, `django.middleware.gzip.GZipMiddleware` if no proxy compression.
- Templates: `defer` scripts, explicit image dimensions, `loading="lazy"` below the fold only.
- Images: thumbnails in the right size (`sorl-thumbnail`, `easy-thumbnails`), WebP/AVIF variants.

## Laravel

- Assets: `@vite` with a production build (hashed, split), `Vite::prefetch()` for chunks; never ship the dev server.
- TTFB: `php artisan optimize` (config, route, view cache), eager loading (`with()`), `Cache::remember`, response caching (`spatie/laravel-responsecache`), Octane for high traffic.
- Headers: long cache for `/build/*` via the web server; compression in nginx or the CDN.
- Images: resize on upload (`spatie/laravel-medialibrary` conversions, `intervention/image`), serve WebP/AVIF.
- Blade: `defer` scripts, dimensions on images, Livewire `wire:navigate` and lazy components for heavy parts.
