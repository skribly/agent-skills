# Words to avoid in English

The data file of the `writing` skill. `scripts/check.mjs` reads the bullets under **Words** and **Constructions**: the phrase in backticks is matched case-insensitively as whole words, `*` stands for the rest of a word, and the text after `->` is the hint. Edit the lists here; the script has no list of its own.

## Words

- `leverage*` -> use
- `utili*` -> use
- `seamless*` -> say what works without a step, or drop it
- `robust` -> say what it survives (retries, bad input)
- `powerful` -> say what it can do
- `cutting-edge` -> drop it
- `state-of-the-art` -> name the method
- `game-changer` -> say what changed
- `revolutioni*` -> say what changed
- `best-in-class` -> drop it, or give the comparison
- `world-class` -> drop it
- `next-generation` -> name the version
- `empower*` -> let, help
- `unlock*` -> allow, enable
- `elevate*` -> improve, with what improved
- `streamline*` -> simplify, with what got shorter
- `holistic` -> whole, complete
- `synergy` -> drop it
- `delve*` -> look at, read
- `tapestry` -> drop it
- `embark*` -> start
- `pivotal` -> important, or say why
- `basically` -> drop it
- `simply` -> drop it
- `obviously` -> drop it
- `needless to say` -> drop the sentence or keep only the fact
- `feel free to` -> say the action
- `I hope this helps` -> drop it
- `great question` -> drop it
- `as an AI` -> drop it

## Constructions

- `in order to` -> to
- `it is worth noting that` -> state the fact
- `it's worth noting that` -> state the fact
- `it is important to note that` -> state the fact
- `please note that` -> state the fact
- `at the end of the day` -> drop it
- `in today's fast-paced` -> drop it
- `dive into` -> look at, read
- `deep dive` -> review, analysis
- `whether you're` -> name the reader
- `not only` -> say both facts plainly
- `in conclusion` -> drop it; the last paragraph is the conclusion
- `to summari*` -> drop it
- `due to the fact that` -> because
- `at this point in time` -> now
- `has the ability to` -> can
- `a number of` -> the number, or several

## Do instead

- Lead with the result, the decision or the action; context after.
- One idea per sentence, under 25 words; active voice; the subject does the verb.
- Numbers over adjectives: "4 s for 10,000 rows", not "fast".
- Say what is not done or not checked, plainly.
- Use the words of the project and its interface, not new ones.

## Before and after

Before: "In order to provide a seamless experience, we leveraged a robust caching layer that empowers users to unlock faster load times."

After: "Pages now load from a cache: the product list takes 0.4 s instead of 2.1 s."
