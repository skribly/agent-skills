# WCAG 2.2 AA checklist for changed UI

Each line: criterion, what fails it, how to spot it in code. Check only what the change touches.

## Perceivable

- **1.1.1 Non-text content**: `<img>` without `alt`; decorative images need `alt=""`; icon-only buttons need an accessible name (`aria-label`, visually hidden text). Grep `<img`, `<svg`, `<i class=`, `icon`.
- **1.2.x Media**: video without captions, audio without transcript.
- **1.3.1 Info and relationships**: headings by look not by tag; lists built from `div`s; tables without `<th>`/`scope`; inputs without `<label for>` or `aria-labelledby`; groups of radios without `fieldset`/`legend`.
- **1.3.2 Meaningful sequence**: CSS `order`, absolute positioning or `flex-direction: *-reverse` that makes DOM order differ from visual order.
- **1.3.5 Identify input purpose**: personal-data fields without `autocomplete` (`name`, `email`, `tel`, `street-address`, `postal-code`, `cc-number`).
- **1.4.1 Use of colour**: state shown only by colour (error red border without text or icon, links distinguished only by colour inside text).
- **1.4.3 Contrast (minimum)**: text 4.5:1, large text (24 px, or 18.66 px bold) 3:1. Check new colours, opacity, text on images, placeholder text.
- **1.4.4 / 1.4.10 Resize and reflow**: fixed heights clipping text; horizontal scroll at 320 CSS px width; `px` font sizes blocking zoom; `maximum-scale=1` or `user-scalable=no` in the viewport meta.
- **1.4.11 Non-text contrast**: borders of inputs, focus rings, icons that convey meaning: 3:1 against adjacent colours.
- **1.4.12 Text spacing**: fixed-height containers that clip when line or letter spacing grows.
- **1.4.13 Content on hover or focus**: tooltips and popovers must be dismissible (Esc), hoverable and persistent.

## Operable

- **2.1.1 Keyboard**: click handlers on `div`/`span` without `role`, `tabindex="0"` and Enter/Space handling; custom widgets without keyboard support. Grep `@click=` / `onClick=` on non-interactive elements.
- **2.1.2 No keyboard trap**: modals and widgets that capture focus without an exit.
- **2.4.1 Bypass blocks**: skip link to main content on pages with repeated navigation.
- **2.4.2 Page titled**: unique, descriptive `<title>` per route (SPA route changes too).
- **2.4.3 Focus order**: positive `tabindex`; modals not moving focus in on open and back on close.
- **2.4.4 Link purpose**: "click here", "more" without context; icon links without a name.
- **2.4.6 Headings and labels**: descriptive, not duplicated.
- **2.4.7 Focus visible**: `outline: none` or `outline: 0` without a replacement `:focus-visible` style.
- **2.4.11 Focus not obscured (new)**: sticky headers, cookie banners or chat widgets covering the focused element.
- **2.5.3 Label in name**: the accessible name must contain the visible label text.
- **2.5.7 Dragging movements (new)**: drag-only interactions (sliders, sortable lists, maps) need a single-pointer alternative (buttons, inputs).
- **2.5.8 Target size (new)**: pointer targets at least 24 by 24 CSS px, or spaced so a 24 px circle does not overlap another target. Check icon buttons, close buttons, pagination, inline controls.

## Understandable

- **3.1.1 / 3.1.2 Language**: `<html lang>` set; `lang` on passages in another language.
- **3.2.1 / 3.2.2 On focus, on input**: no navigation or submit triggered just by focus or by changing a select.
- **3.2.6 Consistent help (new)**: help links, chat or contact details appear in the same relative place across pages.
- **3.3.1 Error identification**: errors described in text and tied to the field (`aria-describedby`, `aria-invalid="true"`).
- **3.3.2 Labels or instructions**: placeholder is not a label; required fields marked in text, not only with `*` colour.
- **3.3.3 Error suggestion**: say how to fix ("Use the format 12-345").
- **3.3.4 Error prevention**: legal, financial or data-deleting actions are reversible, checked or confirmed.
- **3.3.7 Redundant entry (new)**: do not ask again for data the user already entered in the same process (offer it pre-filled or selectable).
- **3.3.8 Accessible authentication (new)**: no cognitive test (memorising, transcribing, puzzles) without an alternative; allow paste and password managers (no `onpaste` blocking, proper `autocomplete="current-password"` or `one-time-code`).

## Robust

- **4.1.2 Name, role, value**: custom controls expose role and state (`aria-expanded`, `aria-pressed`, `aria-selected`, `aria-checked`); no ARIA that contradicts native semantics; `aria-hidden="true"` never on focusable content.
- **4.1.3 Status messages**: toasts, form success and async results announced through `role="status"` or `aria-live="polite"` (`role="alert"` for errors).

## Quick manual checks (one line each in the report)

- Keyboard: Tab through the changed part; every action reachable, focus always visible and not covered.
- Zoom to 400% (or 320 px wide window): nothing cut off, no horizontal scroll for text.
- Screen reader smoke test: VoiceOver (macOS, Cmd+F5) or NVDA (Windows); names and states announced.
- `prefers-reduced-motion`: large animations reduced or removed.
