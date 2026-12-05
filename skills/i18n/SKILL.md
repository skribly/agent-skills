---
name: i18n
description: Keeps translations complete and correct by finding missing, empty and extra keys per locale, placeholder mismatches and keys used in code but absent from the catalog (JSON, YAML, gettext PO and Laravel lang files), then adds translations in the project's format and extracts hard-coded UI strings. Use for "/i18n", "$i18n", "missing translations", "translate the new strings", "add a language", "check the locale files", "internationalize this component".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Translations and i18n
  category: quality
  tags: i18n, translations, localization, l10n
  stacks: web
  version: 0.4.0
---

# i18n

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Check the catalogs (script)

`node scripts/i18n-check.mjs [--base en] [--usage]` (path relative to this file) finds catalogs in `locales/`, `lang/`, `i18n/`, `translations/`, `config/locales/` and `*.po`, then prints per locale: missing keys, empty values, placeholder mismatches (`{name}`, `:name`, `%s`, `{{name}}`) and keys not in the base locale. `--usage` also scans the code for `t('...')`, `$t`, `__()`, `trans()`, `@lang`, `gettext` and lists keys used but missing in the base. Never open whole catalog files to compare them by eye.

## 2. Fix

- Follow the existing structure: same nesting, naming style (`checkout.summary.total`), file per namespace, ordering (keep alphabetical if the file is).
- Missing keys: add them to every locale. Translate only languages you can translate well; for others ask the user, or copy the base text and mark it clearly (`TODO` in a comment or the project's convention), never silently.
- Placeholders and markup must survive translation exactly; plural forms through the library's plural syntax (ICU `{count, plural, one {...} other {...}}`, Laravel `|`, gettext `msgid_plural`), not string concatenation.
- Keys reported as unused can be dynamic (`t(`status.${s}`)`): grep before deleting, and delete only with approval.

## 3. Hard-coded strings in the change

In the changed UI files, user-facing literals (labels, buttons, messages, `alt`, `aria-label`, titles) move into the catalog using the project's helper. Do not translate log messages, API field names or user data.

## 4. Formats and locale details

Dates, numbers and currency through `Intl` or the framework's formatter with the active locale, never manual formatting. Check right-to-left support if an RTL locale exists. Keep text expansion in mind for German or Polish (~30% longer): no fixed widths on labels.

## 5. Verify

Re-run the script until it reports `complete` for the touched locales, run the type check (typed keys in some setups), and view the changed screen in a second language if the `browser-check` skill is available and the user agrees.

## Report

Per locale: keys added, fixed placeholders, strings extracted (file:line), and anything left for a human translator.
