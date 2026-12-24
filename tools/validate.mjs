// node tools/validate.mjs data/**/rounds.jsonl
import { readFileSync } from 'node:fs'
import { read, check } from './format.mjs'
let bad = 0
for (const f of process.argv.slice(2)) { const rows = read(readFileSync(f, 'utf8')), ids = new Set(rows.map(r => r.id)), out = rows.flatMap((r, i) => check(r).map(b => `${f}:${i + 1} ${b}`)); if (ids.size !== rows.length) out.push(f + ': two rounds share an id'); bad += out.length; console.log(out.length ? out.slice(0, 20).join('\n') : `${f}: ${rows.length} rounds, all in the format`) }
process.exit(bad ? 1 : 0)
