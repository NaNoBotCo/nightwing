// Benchmark results → rounds in the format.  node tools/bench-rounds.mjs --out data/machine --month 2026-12 bench/results/*.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'
import { fromBench, lines, table, check } from './format.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }, out = arg('out', 'data/machine')
const files = process.argv.slice(2).filter((x, i, a) => x.endsWith('.json') && !a[i - 1]?.startsWith('--')).sort()
// Left out: played with test answers in the prompt; secrets that a model wrote and partly made up.
const LEAVE = new Set(['dev-2-with-leaked-examples', 'tricky-blind', 'sacred-blind'])
const rows = new Map(); let left = 0, empty = 0
for (const f of files) { const run = basename(f, '.json'); for (const r of JSON.parse(readFileSync(f, 'utf8')).res || []) { if (LEAVE.has(run)) { left++; continue } const row = fromBench(r, run, arg('month')); row ? rows.set(row.id, row) : empty++ } }
const all = [...rows.values()], bad = all.flatMap(r => check(r).map(b => r.id + ': ' + b)); if (bad.length) { console.error(bad.slice(0, 20).join('\n')); process.exit(1) }
mkdirSync(out, { recursive: true }); writeFileSync(out + '/rounds.jsonl', lines(all)); writeFileSync(out + '/turns.csv', table(all))
console.log(`${all.length} rounds, ${all.reduce((n, r) => n + r.log.length, 0)} turns, ${new Set(all.map(r => r.secret)).size} secrets. Left out: ${left} on purpose, ${empty} with no turns recorded.`)
