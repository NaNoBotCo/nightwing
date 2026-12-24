// Rounds → lessons. No model, no network: the same file gives the same lessons anywhere.
//   node tools/lessons.mjs data/machine/rounds.jsonl [more.jsonl] [--learned learned.json] [--out lessons.json]
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { lessons } from '../src/lessons.mjs'
import { read, check, toRound } from './format.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const text = process.argv.slice(2).filter(x => x.endsWith('.jsonl')).map(f => readFileSync(f, 'utf8')).join(''), rows = read(text)
const bad = rows.flatMap((r, i) => check(r).map(b => `line ${i + 1}: ${b}`)); if (bad.length) { console.error(bad.slice(0, 20).join('\n')); process.exit(1) }
const learned = arg('learned') ? JSON.parse(readFileSync(arg('learned'), 'utf8')) : [], l = lessons(rows.map(toRound), learned)
const made = JSON.stringify({ format: 'nightwing-lessons/1', rounds: rows.length, rounds_sha256: createHash('sha256').update(text).digest('hex'), ...l }, null, 1) + '\n'
if (arg('out')) writeFileSync(arg('out'), made)
console.log(`${rows.length} rounds: ${l.known.length} secrets known, ${Object.keys(l.next).length} questions added, ${l.dropped.length + l.duds.length} dropped, ${l.tired.length} tired guesses. sha256 ${createHash('sha256').update(made).digest('hex').slice(0, 16)}`)
