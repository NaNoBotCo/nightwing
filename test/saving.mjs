// Saving and reuse, on a server of your own.  OWNER_KEY=... node test/saving.mjs http://localhost:8787
// It plays as a person, so it leaves two rounds in that server's memory. Not for the game that people play.
import assert from 'node:assert/strict'
const base = process.argv[2] || 'http://localhost:8787', key = process.env.OWNER_KEY
assert(/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base), 'a local server only')
const post = (p, b, h = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...h }, body: JSON.stringify(b) })
const seat = async () => (await post('/api/enter', { key })).headers.get('set-cookie').split(';')[0]
const move = async (c, m) => { const r = await post('/api/round', m, { Cookie: c }), d = await r.json(); assert.equal(r.status, 200, JSON.stringify(d)); return d }
const saved = async c => (await (await fetch(base + '/api/score', { headers: { Cookie: c } })).json()).learned.rounds
const play = async start => { const c = await seat(), before = await saved(c); let v = await move(c, { do: 'start', ...start }); v = await move(c, { do: 'answer', seq: v.seq, pick: 0 }); v = await move(c, { do: 'quit', seq: v.seq }); v = await move(c, { do: 'tell', seq: v.seq, own: 'a teapot' }); assert(v.told); return await saved(c) - before }
assert.equal(await play({ terms: 3 }), 1); assert.equal(await play({ terms: 2 }), 0); assert.equal(await play({ terms: 3, machine: true }), 0)
console.log('saved once; not saved without the notice; machine rounds not counted')
