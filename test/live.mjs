// Checks a running server: the door, the headers, and a short round of real model calls.
//   NIGHTWING_KEY=... node test/live.mjs https://nightwing.example.com [turns]
import assert from 'node:assert/strict'
const base = process.argv[2], turns = +(process.argv[3] ?? 6), key = process.env.NIGHTWING_KEY
const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body) })

const page = await fetch(base + '/')
assert.equal(page.status, 200); assert.match(page.headers.get('x-robots-tag'), /noindex/); assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
for (const p of ['/bench/secrets-blind.json', '/src/mind.mjs', '/original/resilience.mjs', '/.dev.vars', '/wrangler.jsonc']) assert.equal((await fetch(base + p)).status, 404, p)
assert.equal((await fetch(base + '/original/ritual.mjs')).status, 200)
assert.equal((await fetch(base + '/api/round')).status, 401)
assert.equal((await post('/api/round', { do: 'start' })).status, 401)
assert.equal((await post('/api/round', { do: 'start' }, { Cookie: 'nw=' + 'a'.repeat(32) + '.' + 'b'.repeat(64) })).status, 401)
assert.equal((await post('/api/enter', { key: 'wrong' })).status, 401)
assert.equal((await post('/api/enter', { key }, { Origin: 'https://elsewhere.example' })).status, 403)
const door = await post('/api/enter', { key })
assert.equal(door.status, 200)
const set = door.headers.get('set-cookie')
assert.match(set, /HttpOnly/); assert.match(set, /Secure/); assert.match(set, /SameSite=Lax/)
const Cookie = set.split(';')[0]
console.log('door: ok')
if (turns === 0) process.exit(0) // the door alone; leaves no mark on the score

const times = []
async function move(m) {
  const t = Date.now(), r = await post('/api/round', m, { Cookie }), d = await r.json()
  times.push(Date.now() - t)
  assert.equal(r.status, 200, JSON.stringify(d))
  return d
}
// The secret is a kite; each answer is the option that shares most words with a truth, else "Not sure".
const truth = 'made by people never alive object thing outdoors sky wind fun play children string many exist light smaller fabric paper park beach flies'.split(' ')
let v = await move({ do: 'start' })
for (let i = 0; i < turns && v.phase !== 'over'; i++) {
  if (v.phase === 'guess') { console.log('  guess:', v.guess); v = await move({ do: 'verdict', seq: v.seq, is: /\bkite\b/i.test(v.guess) ? 'hit' : 'miss' }); continue }
  const s = v.options.map(o => o.toLowerCase().split(/\W+/).filter(w => truth.includes(w)).length), best = Math.max(...s)
  console.log(' ', v.q, '→', best ? v.options[s.indexOf(best)] : 'Not sure')
  v = await move({ do: 'answer', seq: v.seq, pick: best ? s.indexOf(best) : 'unsure' })
}
const seen = await (await fetch(base + '/api/round', { headers: { Cookie } })).json()
assert.equal(seen.seq, v.seq)
if (v.phase !== 'over') v = await move({ do: 'quit', seq: v.seq })
times.sort((a, b) => a - b)
console.log(`round: ok, ${v.turns} turns, median ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`)
console.log('score:', JSON.stringify(await (await fetch(base + '/api/score', { headers: { Cookie } })).json()))
