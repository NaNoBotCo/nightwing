# The round format

`rounds.jsonl` has one round per line, as JSON. The name of the format is `nightwing-round/1`; a change to the fields takes a new number.

| field | type | meaning |
| --- | --- | --- |
| `format` | text | `nightwing-round/1` |
| `id` | text | 16 hex characters. A fingerprint; it does not lead back to a player. |
| `source` | text | `machine` (a model had the secret and answered) or `person` |
| `run` | text | the benchmark run, or the build of the game |
| `month` | text | `YYYY-MM` |
| `result` | text | `solved`, `quit`, `left` (closed after three hours without a tap) or `stopped` (a benchmark limit) |
| `secret` | text or null | what was being guessed |
| `turns` | number | questions and guesses, all counted |
| `solved_at` | number or null | the turn of the right guess |
| `cut` | true/false | true when turns were removed because a player typed an answer |
| `log` | list | the turns, below |

Each turn:

| field | type | meaning |
| --- | --- | --- |
| `n` | number | from 1 |
| `kind` | text | `question` or `guess` |
| `text` | text | the question, or the name guessed |
| `options` | list | the choices shown; empty for a guess |
| `answer` | text or null | the reply. Beside the choices there are `Several of these`, `Both`, `None of these`, `Neither` and `Not sure`. |
| `missed` | true/false | no choice was true of the secret |
| `verdict` | text or null | for a guess: `exact`, `close` or `wrong` |

`turns.csv` is the same data with one turn per row. Its `options` are joined with ` | `. Text that starts with `=`, `+`, `-` or `@` has a `'` in front, so a spreadsheet does not run it.

`lessons.json` (`nightwing-lessons/1`) is made from rounds by `tools/lessons.mjs`:

| field | meaning |
| --- | --- |
| `rounds`, `rounds_sha256` | how many rounds, and the fingerprint of the file they came from |
| `known` | secrets seen before, how often, and the answers that led there |
| `duds` | the model's own questions that missed often; not asked again |
| `dropped` | set questions that missed often; skipped |
| `tired` | popular guesses that were never right; no longer guessed early |
| `next` | questions added where the set ones ran out, by the answers before them |

## What stays out of published rounds from people

- rounds with no known secret, or with a secret that a model took for private or could not place
- in the daily upload: secrets that are not the name of a Wikipedia article, and rounds whose answers are about the player's own life
- rounds begun before the start page said that rounds are published
- the first typed answer and everything after it
- the day and time

The daily upload (`src/publish.mjs`) runs by itself and its checks can be wrong. `tools/pull.mjs` is the way by hand: it lists every secret for the owner to read first.
