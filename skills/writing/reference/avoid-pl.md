# Words to avoid in Polish

The data file of the `writing` skill for Polish texts. `scripts/check.mjs` reads the bullets under **Words** and **Constructions**: the phrase in backticks is matched case-insensitively as whole words, `*` stands for the rest of a word (Polish endings change), and the text after `->` is the hint. Edit the lists here; the script has no list of its own.

## Words

- `dedykowan*` -> przeznaczony, osobny, własny
- `poprzez` -> przez
- `posiada*` -> ma, mają (o rzeczach i programach)
- `bazuj*` -> opiera się na
- `adresowa*` -> rozwiązać, zająć się
- `supportowa*` -> obsługiwać
- `generalnie` -> usuń albo powiedz konkretnie
- `bezproblemowo` -> powiedz, co działa bez dodatkowego kroku
- `rewolucyjn*` -> powiedz, co się zmieniło
- `innowacyjn*` -> nazwij rozwiązanie
- `kompleksow*` -> pełny, cały, albo wymień zakres
- `odnośnie` -> w sprawie, o
- `ewentualnie` -> albo, jeśli trzeba

## Constructions

- `w momencie kiedy` -> gdy
- `w momencie gdy` -> gdy
- `na bazie` -> na podstawie
- `w oparciu o` -> na podstawie
- `przy pomocy` -> za pomocą (o narzędziu)
- `w celu` -> żeby, aby
- `dokon* zmian*` -> zmienić
- `dokon* aktualizacji` -> zaktualizować
- `ma miejsce` -> dzieje się, zdarza się
- `miało miejsce` -> zdarzyło się
- `na chwilę obecną` -> teraz
- `na dzień dzisiejszy` -> dziś
- `jest to` -> zacznij od podmiotu
- `tak naprawdę` -> usuń
- `w zasadzie` -> usuń albo powiedz, kiedy nie
- `warto zauważyć` -> podaj fakt
- `należy podkreślić` -> podaj fakt
- `mam nadzieję, że to pomoże` -> usuń
- `świetne pytanie` -> usuń
- `z przyjemnością` -> usuń, zrób

## Do instead

- Naturalny polski, nie tłumaczony angielski: najpierw wynik albo decyzja, potem kontekst.
- Jedno zdanie, jedna myśl, do 25 słów; strona czynna; czasownik zamiast rzeczownika („zmienić", nie „dokonać zmiany").
- Liczby zamiast przymiotników: „eksport 10 000 wierszy trwa 4 s", nie „eksport jest szybki".
- Rejestr dla czytelnika: „Ty" w tekstach produktu, neutralnie w dokumentacji; polskie cudzysłowy „…" w prozie.
- Słowa projektu i interfejsu, nie nowe synonimy.

## Before and after

Before: „W momencie kiedy użytkownik posiada dedykowane konto, system dokonuje zmiany uprawnień w oparciu o jego rolę."

After: „Gdy użytkownik ma własne konto, system zmienia jego uprawnienia na podstawie roli."
