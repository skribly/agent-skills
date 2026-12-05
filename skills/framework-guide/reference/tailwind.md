# Tailwind CSS: rules

Generated from `rules/tailwind/` by `agent-skills manifest --write`; change the rule files, not this one.

- **tailwind/css-import** (high, 4+): A Tailwind 4 stylesheet starts with `@import "tailwindcss";`. Fix: Replace the directives with the import. [source](https://tailwindcss.com/docs/upgrade-guide)
- **tailwind/theme-in-css** (high, 4+): The Tailwind 4 theme is defined in CSS with `@theme`; a JavaScript config is loaded only with `@config`. Fix: Move tokens to `@theme { --color-brand: ...; }`, or load the old file with `@config "./tailwind.config.js";`. [source](https://tailwindcss.com/docs/upgrade-guide)
- **tailwind/postcss-plugin** (medium, 4+): Tailwind 4 runs through `@tailwindcss/postcss` or `@tailwindcss/vite`, not the `tailwindcss` PostCSS plugin. Fix: Use `@tailwindcss/postcss` in PostCSS, or the `@tailwindcss/vite` plugin in Vite. [source](https://tailwindcss.com/docs/upgrade-guide)
- **tailwind/renamed-utilities** (medium, 4+): Tailwind 4 markup uses the renamed shadow, radius, blur and outline utilities. Fix: Rename the classes, or run the official upgrade tool, and check the screens. [source](https://tailwindcss.com/docs/upgrade-guide)
- **tailwind/border-ring-defaults** (low, 4+): Tailwind 4 markup sets the border colour and the ring width it means. Fix: Add the colour (`border-gray-200`) and width (`ring-3`) explicitly. [source](https://tailwindcss.com/docs/upgrade-guide)
