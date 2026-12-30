# Doodle (Garabato)

One draws, the others type guesses. For 2 to 6, or alone against the clock. Not called after the board game: that name is a trademark.

## Rules

- The drawer picks one of three words of the chosen difficulty. The others see its category.
- The first right guess ends the turn: one point for the guesser and one for the drawer.
- **Two players** play together, because every hit helps both. The result is "5 of 8".
- **Settings before each game:** easy, medium or hard (medium), drawings each, 1 to 5 (4 with two players, otherwise 2), and 60, 90 or 120 seconds (90).
- Each word exists in English and Spanish, and a guess counts in either. Case, accents, articles, plurals and listed synonyms are forgiven. A near miss says so.
- **Alone:** 30 seconds a word, for 3, 5 or 10 words (5), at the chosen difficulty. You say when it is done. The result is the average; a word out of time counts as 30.
- There is no scoring of guesses said aloud. Push to talk still works, so not saying the word is up to the drawer.

## How it works

| Part | Where | How |
|---|---|---|
| Turns, points, wrong guesses | `doodle-core.ts` | Shared state in `sync.ts`, like Generala |
| The word | `doodle.ts` | Only on the drawer's phone until the turn ends |
| Judging and the clock | `doodle.ts` | Only the drawer's phone, so phones cannot disagree |
| The drawing | `ink.ts`, `pad.ts` | A list of numbers that only grows; undo and clear are entries too |
| Words | `words.ts` | 500, by category and difficulty |
| Alone | `doodle-solo.ts` | No link at all |

The drawing is outside the shared state because that one is sent whole on every change.

- **Direct:** new strokes leave about 12 times a second.
- **Relays:** one piece every 2 seconds, or one second per viewer on relays if that is longer. The viewer draws it at a steady pace. Pieces say where they start, so a gap is noticed and asked for again.
- **Reloading** keeps the turn for the drawer, and gives a viewer the whole drawing again.
- **A drawer who left** can be skipped in a group. With two contacts the game waits.

## Known limits

- Someone on relays sees the drawing a few seconds late, so they are behind in the race. When time is up, the drawer's phone waits 4 more seconds for guesses on their way.
- Phones from before Doodle do not show the invitation. Those with its first version, without difficulty, can play, but offer their own mix of words when they draw.
