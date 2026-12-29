/*
 * Titles and failure lines of the shared Skribly WCAG 2.2 rules, in English and Polish under the same keys. A
 * placeholder is {name}; ruleText fills it and falls back to English for a language that is not here. A finding
 * carries text of one language; its rule id, impact and WCAG references never change with the language.
 */

export const DISCLAIMERS = Object.freeze({
  en: 'Automated checks detect only a subset of accessibility, performance, SEO, and privacy issues. A passing report is not a legal compliance statement (WCAG, EAA, Polish Digital Accessibility Act, GDPR, or ePrivacy).',
  pl: 'Automatyczne testy wykrywają jedynie część problemów z dostępnością, wydajnością, SEO i prywatnością. Pozytywny wynik raportu nie stanowi oświadczenia o zgodności prawnej (WCAG, EAA, ustawa o dostępności cyfrowej, RODO ani ePrivacy).'
})

export const RULE_TEXTS = Object.freeze({
  en: Object.freeze({
    'skribly.target-size-minimum': Object.freeze({
      title: 'Interactive target smaller than 24 x 24 CSS pixels',
      fails:
        'Rendered box is {width} x {height} CSS px (< 24 x 24 CSS px) and its 24 px spacing circle intersects an adjacent target.',
      inline: 'Inline text link is {width} x {height} CSS px; confirm WCAG 2.5.8 inline exception applies.',
      native:
        'Native control at the size the browser gives it is {width} x {height} CSS px; confirm WCAG 2.5.8 user agent control exception applies.'
    }),
    'skribly.touch-target-recommended': Object.freeze({
      title: 'Touch control smaller than the recommended 44 x 44 CSS pixels',
      advice:
        'Rendered box is {width} x {height} CSS px on a {viewport} px wide screen; 44 x 44 CSS px is recommended for touch (WCAG 2.5.5, level AAA, not required for AA).'
    }),
    'skribly.focus-not-obscured': Object.freeze({
      title: 'Focused control is hidden behind fixed content',
      fails: 'While it has keyboard focus the control is entirely covered by {cover}.',
      ambiguous:
        'While it has keyboard focus the control lies behind {cover}, which may be see-through or cover only a part; confirm the control can be seen.'
    }),
    'skribly.focus-order-visual-jump': Object.freeze({
      title: 'Focus order has positive tabindex or large backward visual jump',
      positive: 'Positive tabindex ({tabIndex}) disrupts natural DOM focus order.',
      jump: 'Focus jumps backward vertically by {distance} CSS px inside landmark "{landmark}" after {previous}.',
      moved:
        'Focus did not stay here: the page moved it to {to} (controls that behave this way: {count}). Confirm the keyboard can leave that place (WCAG 2.1.2).'
    }),
    'skribly.focus-appearance-visible': Object.freeze({
      title: 'Control does not show that it has keyboard focus',
      fails: 'Nothing on or next to the control changes its look when it receives keyboard focus, and it has no outline.',
      unchanged:
        'Nothing on or next to the control changes its look when it receives keyboard focus: its outline ({outline}) is there without the focus too.',
      caret:
        'Only the text cursor shows the focus: nothing on or next to the field changes its look. Confirm the cursor is easy to find.',
      pointer:
        'The browser did not count this focus as keyboard focus, so the look for :focus-visible could not be read. Walk to the control with Tab and look.',
      unfocusedPage:
        'The page itself did not have the focus of the browser window, so no focus look could be read. Click into the page and run the audit again.'
    })
  }),
  pl: Object.freeze({
    'skribly.target-size-minimum': Object.freeze({
      title: 'Cel interakcji mniejszy niż 24 x 24 piksele CSS',
      fails:
        'Element ma na ekranie {width} x {height} px CSS (mniej niż 24 x 24), a okrąg odstępu o średnicy 24 px przecina sąsiedni cel.',
      inline: 'Link w tekście ma {width} x {height} px CSS; sprawdź, czy obejmuje go wyjątek „w tekście” z WCAG 2.5.8.',
      native:
        'Natywna kontrolka w rozmiarze przeglądarki ma {width} x {height} px CSS; sprawdź, czy obejmuje ją wyjątek „kontrolka przeglądarki” z WCAG 2.5.8.'
    }),
    'skribly.touch-target-recommended': Object.freeze({
      title: 'Element dotykowy mniejszy niż zalecane 44 x 44 piksele CSS',
      advice:
        'Element ma {width} x {height} px CSS na ekranie o szerokości {viewport} px; dla dotyku zaleca się 44 x 44 px CSS (WCAG 2.5.5, poziom AAA, nie jest wymagane dla AA).'
    }),
    'skribly.focus-not-obscured': Object.freeze({
      title: 'Element z fokusem jest zasłonięty przez przypiętą treść',
      fails: 'Gdy element ma fokus klawiatury, w całości zasłania go {cover}.',
      ambiguous:
        'Gdy element ma fokus klawiatury, leży za {cover}; ta treść może przeświecać albo zasłaniać tylko część. Sprawdź, czy element widać.'
    }),
    'skribly.focus-order-visual-jump': Object.freeze({
      title: 'Kolejność fokusu ma dodatni tabindex albo duży skok wstecz',
      positive: 'Dodatni tabindex ({tabIndex}) zaburza naturalną kolejność fokusu.',
      jump: 'Fokus cofa się w pionie o {distance} px CSS w obrębie regionu „{landmark}”, po elemencie {previous}.',
      moved:
        'Fokus tu nie został: strona przeniosła go do {to} (elementów, które tak się zachowują: {count}). Sprawdź, czy klawiaturą da się stamtąd wyjść (WCAG 2.1.2).'
    }),
    'skribly.focus-appearance-visible': Object.freeze({
      title: 'Element nie pokazuje, że ma fokus klawiatury',
      fails: 'Po otrzymaniu fokusu klawiatury nic na elemencie ani obok niego nie zmienia wyglądu, a obrysu nie ma.',
      unchanged:
        'Po otrzymaniu fokusu klawiatury nic na elemencie ani obok niego nie zmienia wyglądu: obrys ({outline}) jest też bez fokusu.',
      caret:
        'Fokus pokazuje tylko kursor tekstowy: nic na polu ani obok niego nie zmienia wyglądu. Sprawdź, czy kursor łatwo znaleźć.',
      pointer:
        'Przeglądarka nie uznała tego fokusu za fokus klawiatury, więc nie dało się odczytać wyglądu :focus-visible. Przejdź do elementu klawiszem Tab i sprawdź.',
      unfocusedPage:
        'Strona nie miała fokusu okna przeglądarki, więc nie dało się odczytać wyglądu fokusu. Kliknij w stronę i uruchom audyt jeszcze raz.'
    })
  })
})

export const languageOf = (lang) => (Object.hasOwn(RULE_TEXTS, String(lang)) ? String(lang) : 'en')

export const disclaimer = (lang) => DISCLAIMERS[languageOf(lang)]

export function ruleText(ruleId, key, values = {}, lang = 'en') {
  const text = RULE_TEXTS[languageOf(lang)][ruleId][key]
  return text.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name]) : whole))
}
