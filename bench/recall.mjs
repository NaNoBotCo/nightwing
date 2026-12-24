// How often is the secret among the ideas? Replays recorded rounds up to a given turn and asks for ideas once.
//   node bench/recall.mjs --variants a,b [--at 8,14] [--rps 3.4] files...
import { readFileSync } from 'node:fs'
import { exchange, unpack, freshPrompt, FRESH } from '../src/mind.mjs'
import { viaHttp, asker, cost, MODELS } from '../src/provider.mjs'
import { pace } from './pace.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const files = process.argv.slice(2).filter((x, i, a) => x.endsWith('.json') && !a[i - 1]?.startsWith('--'))
const { CLOUDFLARE_ACCOUNT_ID: acct, CLOUDFLARE_API_TOKEN: tok } = process.env
const run = pace(viaHttp(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1/chat/completions`, tok), +arg('rps', 3.4))
const spent = {}; let who = ''
const plain = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()
const DROP = /^(an?|the|of|my|novel|song|city|classic|paperback|pair|bottle|bunch|red|vintage|wooden|and|in|on|smell|out|myself|house|ten|model|3)$/
const keys = s => plain(s.replace(/\(.*?\)/g, '')).split(' ').filter(w => !DROP.test(w))
const EXTRA = { 'the smell of rain on dry ground': ['petrichor'] }
const has = (secret, name) => { const n = plain(name), k = keys(secret); return (EXTRA[secret] || []).some(x => n.includes(x)) || (k.length && k.every(w => n.includes(w.replace(/s$/, '')))) }
const cases = files.flatMap(f => JSON.parse(readFileSync(f)).res).flatMap(r => arg('at', '8,14').split(',').map(Number).filter(L => (r.log?.length || 0) >= L).map(L => ({ secret: r.secret, log: r.log.slice(0, L) })))
const { VARIANTS } = await import(process.cwd() + '/bench/variants.mjs')
await Promise.all(arg('variants', Object.keys(VARIANTS).join(',')).split(',').map(async v => {
  let usd = 0, ms = []; const ask = asker(run, { timeout: 90000, patience: 90000, onUse: u => { usd += u.usd; ms.push(u.ms) } })
  const got = await Promise.all(cases.map(async c => { try { const ideas = await VARIANTS[v]({ ask, log: c.log, said: JSON.stringify({ exchange: exchange(c.log) }) }); return { c, ideas, hit: ideas.findIndex(n => has(c.secret, n)) } } catch (e) { return { c, ideas: [], hit: -1, err: e.message } } }))
  const at = arg('at', '8,14').split(',').map(Number).map(L => { const g = got.filter(x => x.c.log.length === L); return `turn ${L}: ${g.filter(x => x.hit >= 0).length} of ${g.length}` })
  console.log(v.padEnd(12), at.join(' | '), '| in first three:', got.filter(x => x.hit >= 0 && x.hit < 3).length, '| errors', got.filter(x => x.err).length, [...new Set(got.filter(x => x.err).map(x => x.err.slice(0, 70)))].slice(0, 3).join('; '), '| $' + usd.toFixed(3))
  if (arg('show')) for (const g of got.slice(0, +arg('show'))) console.log('   ', g.c.secret, g.c.log.length, g.hit, '|', g.ideas.join(' / ').slice(0, 260))
}))
