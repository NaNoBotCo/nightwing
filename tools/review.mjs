// The background review by hand: drafts a new question where the set ones run out, replays the rounds with and without it,
// and writes down only those that did better. Uses a model (see bench/door.mjs).
//   node tools/review.mjs data/people/rounds.jsonl [--learned learned.json] [--branches 1] [--usd 0.20]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { branches, trial } from '../src/lessons.mjs'
import { asker } from '../src/provider.mjs'
import { pace } from '../bench/pace.mjs'
import { door } from '../bench/door.mjs'
import { read, toRound } from './format.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }, file = arg('learned', 'learned.json')
let usd = 0; const ask = asker(pace(door(), 1.5), { timeout: 60000, patience: 60000, onUse: u => { usd += u.usd } })
const rounds = process.argv.slice(2).filter(x => x.endsWith('.jsonl')).flatMap(f => read(readFileSync(f, 'utf8'))).map(toRound), learned = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
const found = branches(rounds, learned); console.log(`${found.length} branches with enough rounds`)
for (const b of found.slice(0, +arg('branches', 1))) {
  const won = await trial(ask, b, { open: async () => usd < +arg('usd', .2) })
  console.log(b.path, '|', b.rounds.length, 'secrets |', won ? `added: ${won.q} [${won.options.join(', ')}] ${won.before} -> ${won.after}` : won === null ? 'nothing did better' : 'broken off')
  if (won) learned.push(won)
}
writeFileSync(file, JSON.stringify(learned, null, 1) + '\n'); console.log('$' + usd.toFixed(3))
