# Nightwing — Always Be Learning (ABL)

ABL is a permanent product requirement, not a one-off task. Nightwing must improve from actual completed games without the owner remembering to request that work.

For every change to gameplay, questions, guesses, data or memory:

1. Run `npm test`, `npm run validate`, `npm run lessons`, and `npm run check`. If the machine corpus changes, commit its regenerated lessons snapshot. Do not train on blind evaluation secrets or alter the test denominator to make a result look better.
2. Distinguish collecting a game, incorporating its safe evidence into live memory, trying a proposed change, accepting it, and demonstrating a gain on new games. Never call logging alone learning.
3. Review misses, quit/told rounds, misleading questions, premature guesses, recurring confusions, and missing subkind distinctions. Prefer narrowing by kinds. Keep contradictory answers and wrong guesses as negative evidence; do not learn a player's private typed words.
4. Preserve the live Memory review alarm and independent scheduled watchdog. Check **Score → Learning** after a real authorized test game and after a review. Report saved rounds, the last review outcome, accepted/rejected trials, and whether memory is current. Do not claim a deployed change until the deployed Worker is confirmed.
5. For changes to the question/guess engine, compare against the existing version on unseen, culturally diverse secrets. Report solved by question 11 and 24, wrong guesses before 11, unresolved/abandoned rounds, cost, and recall false positives. The target is 60% by 11 and 96% by 24, no premature wrong guesses, and useful guesses later. A replay gain is a candidate, not proof of a live gain.
6. Never publish raw private games, personal details, or owner secrets. Train only from appropriately consented, bounded and sanitized evidence. Public CI uses the committed machine corpus only.

If ABL is stalled, diagnose and repair it before declaring a gameplay task complete. A budget/evidence deferral is honest; an unobserved or silently disabled learning loop is not.
