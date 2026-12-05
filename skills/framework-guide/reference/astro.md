# Astro: rules

Generated from `rules/astro/` by `agent-skills manifest --write`; change the rule files, not this one.

- **astro/no-astro-db** (high, 7+): An Astro 7 project does not import `astro:db` or depend on `@astrojs/db`, which v7 removed. Fix: Remove the package and move the tables to Drizzle ORM used directly, to `node:sqlite` with the Node adapter, or to the database client of the host. [source](https://docs.astro.build/en/guides/upgrade-to/v7/)
- **astro/close-tags** (medium, 7+): Astro 7 templates close every non-void element and nest elements as HTML allows. Fix: Run the build after the upgrade, add each missing closing tag, and replace invalid nesting with a valid container. [source](https://docs.astro.build/en/guides/upgrade-to/v7/)
- **astro/transition-event-names** (medium, 7+): Astro 7 code listens to view transition events by name, not through the removed `astro:transitions` constants and helpers. Fix: Compare `event.type` with the lifecycle event names such as `'astro:before-preparation'` and `'astro:after-swap'`, and drop `createAnimationScope()`. [source](https://docs.astro.build/en/guides/upgrade-to/v7/)
- **astro/inline-whitespace** (low, 7+): Astro 7 templates write an explicit `{" "}` where a space between inline elements must survive. Fix: Put `{" "}` between inline elements that need a space, or set `compressHTML: true` in `astro.config.*` to keep the HTML-aware behaviour of 6. [source](https://docs.astro.build/en/guides/upgrade-to/v7/)
