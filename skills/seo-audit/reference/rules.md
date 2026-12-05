# SEO thresholds and hints

| Item | Good | Notes |
|---|---|---|
| `<title>` | 30-60 chars, unique per page | primary keyword first, brand last (`Product - Brand`) |
| meta description | 70-160 chars, unique | no keyword stuffing; it is the snippet, not a ranking factor |
| H1 | exactly one, matches page intent | headings in order (no H2 to H4 jump) |
| canonical | absolute URL, self-referencing on indexable pages | same protocol and host as the production site; never points to a redirect or noindex page |
| robots meta | absent or `index,follow` on production | `noindex` on staging is fine; also check the `X-Robots-Tag` header |
| hreflang | reciprocal, absolute URLs, includes `x-default` | every language version lists all others and itself |
| `lang` | set on `<html>`, matches content | |
| Open Graph | `og:title`, `og:description`, `og:image` (1200x630, absolute), `og:url` | `twitter:card` = `summary_large_image` for big previews |
| images | meaningful `alt`, `width`/`height`, modern formats, lazy below the fold | never lazy-load the LCP image; give it `fetchpriority="high"` |
| links | descriptive anchor text, no `href="#"` for navigation | internal links crawlable (`<a href>`, not JS-only click handlers) |
| status | 200 for indexable pages; 301 for moved; 404/410 for gone | avoid redirect chains (more than 1 hop) |
| robots.txt | reachable at `/robots.txt`, does not block CSS/JS, lists `Sitemap:` | `Disallow: /` on production is a critical finding |
| sitemap.xml | only canonical, 200, indexable URLs; under 50,000 URLs or 50 MB per file | use a sitemap index for more |

## Structured data (JSON-LD)

- Must parse as JSON; `@context` is `https://schema.org`.
- Common types and required fields:
  - `Organization`: `name`, `url`, `logo`.
  - `Product`: `name`, `image`, and `offers` (`price`, `priceCurrency`, `availability`) or `review`/`aggregateRating`.
  - `Article` / `BlogPosting`: `headline`, `image`, `datePublished`, `author`.
  - `BreadcrumbList`: `itemListElement` with `position`, `name`, `item`.
  - `FAQPage`: only for real FAQ content visible on the page.
  - `LocalBusiness`: `name`, `address`, `telephone`, `openingHours`.
- Data in JSON-LD must match visible content.
- Validate with the Rich Results Test or validator.schema.org (manual step; give the user the URL).

## JavaScript-rendered sites

If the fetched HTML lacks the content the browser shows, the page depends on client-side rendering: recommend SSR, SSG or prerendering for indexable pages, and verify with "View page source" versus the rendered DOM.
