# Nightwing

A guessing game. You think of something, a moth asks multiple-choice questions and guesses. It remembers finished rounds and uses them in later ones.

This repository has the game, the benchmark, 285 recorded rounds, and the tools that turn rounds into lessons. All the rounds here were played by machines: one model asked, another had the secret and answered. They are not results from people.

## Try the data

Node 24 or later. Nothing to install, no model, no network:

```sh
npm test
npm run validate
npm run lessons
npm run check
```

`lessons` reads `data/machine/rounds.jsonl` and writes `lessons.json`. The same rounds give the same file, byte for byte. `check` replays each tenth of the rounds with lessons from the other nine:

```
285 rounds with a known secret.
By turn  4: seen before and recalled 67 of 218. New, but something else recalled 23 of 67. Early guess allowed: right 30, wrong 50 at most.
By turn  8: seen before and recalled 66 of 218. New, but something else recalled 24 of 67. Early guess allowed: right 32, wrong 64 at most.
By turn 11: seen before and recalled 66 of 218. New, but something else recalled 24 of 67. Early guess allowed: right 32, wrong 62 at most.
By turn 14: seen before and recalled 65 of 218. New, but something else recalled 24 of 67. Early guess allowed: right 31, wrong 65 at most.
```

Many of these rounds come from earlier versions that asked different questions, so the recall is low.

## How a round goes

1. A short run of set questions, with no model call (`NEXT` in `src/mind.mjs`).
2. Then a model lists at least eight ideas, drops those a reply rules out, and drafts three questions. The one that splits the ideas best is asked.
3. It guesses when one idea stands out, when a popular pick fits, or when one or two secrets from earlier rounds began with the same answers.
4. From turn 25 a slower model takes over. A round has no last turn.

## How it learns

1. A finished round is saved in one format: [FORMAT.md](FORMAT.md).
2. `src/lessons.mjs` turns saved rounds into lessons: secrets seen before, questions that miss, popular guesses that are never right.
3. Where the set questions run out and at least four secrets are known, a model drafts a new question. The saved rounds are replayed with and without it. It goes in when the secret ranks higher with it.

In the hosted game steps 2 and 3 run by themselves, at most one new question a day under the default review interval. The first saved round schedules a review; an hourly cron watchdog recovers a missing or stale review alarm. The watchdog itself makes no model calls. The **Score → Learning** panel shows active saved rounds, pending checks, the latest review outcome and next scheduled review, plus accepted and rejected trials. Learning is bounded by the game budget and only eligible, tap-only evidence enters shared lessons; free-text answers and their downstream turns are excluded. A review that finds no new evidence or fails its replay is not counted as an improvement.

The public machine corpus is audited daily and on changes by GitHub Actions, without model calls or private round exports. Its held-out recall diagnostic is not proof of a live accuracy gain. See [CLAUDE.md](CLAUDE.md) for the permanent ABL checklist.

By hand:

```sh
node tools/lessons.mjs data/machine/rounds.jsonl --out lessons.json
node tools/review.mjs data/machine/rounds.jsonl --learned learned.json
node tools/lessons.mjs data/machine/rounds.jsonl --learned learned.json --out lessons.json
node bench/selfplay.mjs --set blind --n 12 --lessons lessons.json --out bench/results/blind-with-lessons.json
```

The review and the benchmark call a model, so their results vary from run to run. Use any address that speaks Chat Completions with JSON schemas (`MODEL_URL`, `MODEL`, `MODEL_KEY`), or Cloudflare (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`). With Cloudflare, four models share the work; with `MODEL_URL`, one model does it all, the player's side included.

## Run the game

A Cloudflare account with Workers AI, or `MODEL_URL` as above.

```sh
echo 'OWNER_KEY="choose-a-long-random-word"' > .dev.vars
npx wrangler dev
```

Open `http://localhost:8787/#k=` followed by your key. `npx wrangler deploy` puts it online; set the key there with `npx wrangler secret put OWNER_KEY`. `DAY_USD` in `wrangler.jsonc` is the daily limit for model calls.

The start page tells players that rounds are saved for 90 days, and that a round with a common secret is published on Hugging Face for good. The page sends the number of that text with the first tap, and the saving code skips a round that comes without it.

To publish rounds by players, set `HF_REPO` in `wrangler.jsonc` to your dataset and put a token that may write to it in the secret `HF_TOKEN`. About once a day `src/publish.mjs` adds a file to `data/people`. It takes a round only when a model and then Wikipedia both know the secret, the answers are not about the player's own life, and the round began under the present start page. The dataset's README needs a `configs:` list in its header. Without the token nothing goes out; change the start page to match.

`node tools/pull.mjs` downloads your saved rounds, leaves out what has to stay private, and lists the secrets for you to read.

## Results so far

Machine player, taps only, the same 12 secrets, none seen while building:

| | solved by turn 11 | by turn 24 |
| --- | --- | --- |
| second version | 1 | 3 |
| third version | 2 | 6 |

Another 13 unseen secrets, third version: 4 by turn 11, 6 by turn 24. Popular picks took 3 to 8 questions. The targets are 60% by turn 11 and 96% by turn 24. The effect of lessons on new rounds has not been measured beyond single tries.

## Licence

Code: MIT, see [LICENSE](LICENSE). Rounds and lessons (`data/`, `lessons.json`): CC BY 4.0, see [data/LICENSE](data/LICENSE). Credit: NaNoBotCo

