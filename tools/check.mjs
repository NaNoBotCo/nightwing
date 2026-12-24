// Does memory help? Each tenth of the rounds is replayed with lessons from the other nine. No model, no network.
//   node tools/check.mjs data/machine/rounds.jsonl
import { readFileSync } from 'node:fs'
import { lessons, remembered } from '../src/lessons.mjs'
import { alike } from '../src/mind.mjs'
import { read, toRound } from './format.mjs'
const rounds = process.argv.slice(2).flatMap(f => read(readFileSync(f, 'utf8'))).sort((a, b) => a.id < b.id ? -1 : 1).map(toRound).filter(r => r.secret), FOLDS = 10
let seen = 0, fresh = 0; const at = [4, 8, 11, 14], n0 = () => Object.fromEntries(at.map(n => [n, 0])), by = n0(), wrong = n0(), early = n0(), misled = n0()
for (let f = 0; f < FOLDS; f++) {
  const lore = lessons(rounds.filter((_, i) => i % FOLDS !== f))
  for (const r of rounds.filter((_, i) => i % FOLDS === f)) {
    const before = lore.known.some(k => alike(k.name, r.secret)); before ? seen++ : fresh++
    for (const n of at) { const names = remembered(r.log.slice(0, n), lore), right = names.some(x => alike(x, r.secret)), few = names.length > 0 && names.length <= 2; if (before) by[n] += right; else wrong[n] += names.length > 0; early[n] += few && right; misled[n] += few && !right }
  }
}
console.log(`${rounds.length} rounds with a known secret.`)
for (const n of at) console.log(`By turn ${String(n).padStart(2)}: seen before and recalled ${by[n]} of ${seen}. New, but something else recalled ${wrong[n]} of ${fresh}. Early guess allowed: right ${early[n]}, wrong ${misled[n]} at most.`)
