import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { publish, known, close, withPeople, SHARED, ENOUGH, WAIT, AGREED } from '../src/publish.mjs'
import { check } from '../src/format.mjs'
import { NEXT } from '../src/mind.mjs'
import { TERMS } from '../src/round.mjs'

const CARD = `---\npretty_name: X\nconfigs:\n- config_name: rounds\n  default: true\n  data_files:\n  - split: train\n    path: data/machine/rounds.jsonl\n---\n\n# X\n`
const PAGES = { 'Bad breath': {}, Teapot: {}, Volcano: {}, Umbrella: {}, Kite: {}, Lantern: {}, 'John Smith': { pageprops: { disambiguation: '' } }, Jennifer: { description: 'Name list' } }
// Stands in for Wikipedia and Hugging Face.
function net({ wiki = true, commit = 200 } = {}) {
  const sent = [], asked = [], files = { 'README.md': CARD }
  const get = async (url, o = {}) => {
    url = String(url)
    if (url.includes('wikipedia.org')) { if (!wiki) throw new Error('down'); const t = new URL(url).searchParams.get('titles').split('|'), up = x => x[0].toUpperCase() + x.slice(1); asked.push(t.length); return Response.json({ query: { normalized: t.filter(x => up(x) !== x).map(x => ({ from: x, to: up(x) })), redirects: [{ from: 'Brolly', to: 'Umbrella' }], pages: [...new Set(t.map(up).map(x => x === 'Brolly' ? 'Umbrella' : x))].map(x => PAGES[x] ? { pageid: 1, ns: 0, title: x, ...PAGES[x] } : { ns: 0, title: x, missing: true }) } }) }
    if (url.endsWith('/resolve/main/README.md')) return new Response(files['README.md'])
    if (url.includes('/commit/main')) {
      sent.push({ url, auth: o.headers.Authorization, raw: o.body }); if (commit !== 200) return new Response('no', { status: commit })
      for (const l of o.body.trim().split('\n').map(l => JSON.parse(l))) if (l.key === 'file') files[l.value.path] = Buffer.from(l.value.content, 'base64').toString('utf8')
      return Response.json({ ok: true })
    }
    throw new Error('unexpected ' + url)
  }
  return { get, sent, asked, files, set: v => { commit = v } }
}
const Q = (q, a, x = {}) => ({ q, options: ['Yes', 'No'], a, ...x }), LOG = [Q('One?', 'Yes'), Q('Two?', 'No'), Q('Three?', 'Yes')]
function table() {
  const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE rounds (id TEXT PRIMARY KEY, at INTEGER, build TEXT, source TEXT, terms INTEGER, how TEXT, turns INTEGER, secret TEXT, told INTEGER, personal INTEGER, log TEXT);' + SHARED)
  const sql = { exec: (q, ...a) => { const s = db.prepare(q), r = /^\s*SELECT/i.test(q) ? s.all(...a) : (s.run(...a), []); return { toArray: () => r } } }
  let n = 0; const add = (secret, o = {}) => { const r = { id: 'round-' + ++n, at: Date.now() - 1000 + n, build: 'game-5', source: 'person', terms: AGREED, how: 'quit', secret, told: 1, personal: 0, log: LOG, ...o }; sql.exec('INSERT INTO rounds VALUES (?,?,?,?,?,?,?,?,?,?,?)', r.id, r.at, r.build, r.source, r.terms, r.how, r.log.length, r.secret, r.told, r.personal, JSON.stringify(r.log)) }
  return { sql, add, state: () => Object.fromEntries(sql.exec('SELECT id, state FROM shared').toArray().map(x => [x.id, x.state])) }
}
const go = (t, n, o = {}) => publish({ sql: t.sql, get: n.get, base: 'https://hub.test', repo: 'a/b', token: 'secret-token', ...o })
const people = n => Object.keys(n.files).filter(f => f.startsWith('data/people/')), rows = n => people(n).flatMap(f => n.files[f].trim().split('\n').map(l => JSON.parse(l)))
const COMMON = ['bad breath', 'a teapot', 'Volcano', 'an umbrella', 'kite']

test('five common secrets go up in one file, with the table named on the page once', async () => {
  const t = table(), n = net(); COMMON.forEach(s => t.add(s))
  assert.deepEqual(await go(t, n), { sent: 5 }); assert.equal(people(n).length, 1); assert.equal(rows(n).length, 5)
  for (const r of rows(n)) assert.deepEqual(check(r), [])
  assert.match(n.files['README.md'], /config_name: people/); assert.equal(withPeople(n.files['README.md']), null); assert(n.files['README.md'].endsWith('\n# X\n'))
  assert.deepEqual(await go(t, n), { sent: 0 }); assert.equal(n.sent.length, 1)
})
test('what stays home: private, unknown, names, own life, older notice, machine rounds, typed words', async () => {
  const t = table(), n = net(); COMMON.forEach(s => t.add(s))
  const no = [['my mother', {}], ['the scar on my knee', {}], ['aunt Ester', {}], ['John Smith', {}], ['Jennifer', {}], ['lantern', { personal: 1 }], ['lantern', { terms: AGREED - 1 }], ['lantern', { source: 'machine' }], ['', {}], ['lantern', { log: LOG.slice(0, 2) }], ['lantern', { log: [...LOG, Q('What sort of being?', 'Someone in my life')] }], ['lantern', { log: [...LOG, Q('Who?', 'A friend or a love')] }]]
  no.forEach(([s, o]) => t.add(s, o))
  t.add('lantern', { log: [...LOG, Q('Where?', 'under Zelda\'s bed', { own: true }), Q('Is Zelda home?', 'Yes')] })
  assert.deepEqual(await go(t, n), { sent: 6 })
  const text = JSON.stringify(rows(n)); assert(!/Zelda|Ester|scar|mother|Jennifer|Smith/.test(text)); assert(!/round-\d/.test(text))
  const l = rows(n).find(r => r.secret === 'lantern'); assert.equal(l.cut, true); assert.equal(l.log.length, 3)
})
test('a small batch waits for company, a week at most', async () => {
  const t = table(), n = net(); t.add('kite'); t.add('volcano'); assert(ENOUGH > 2)
  assert.deepEqual(await go(t, n), { sent: 0 }); assert.equal(n.sent.length, 0)
  assert.deepEqual(await go(t, n, { now: Date.now() + WAIT + 5000 }), { sent: 2 })
})
test('a refused upload goes again under the same name, and nothing doubles', async () => {
  const t = table(), n = net({ commit: 500 }); COMMON.forEach(s => t.add(s))
  await assert.rejects(go(t, n), /answered 500/); assert(Object.values(t.state()).every(s => s === 'sending')); t.add('lantern')
  n.set(200); assert.deepEqual(await go(t, n), { sent: 5 }); assert.equal(people(n).length, 1)
  const name = b => b.raw.match(/data\/people\/[^"]+/)[0]; assert.equal(name(n.sent[0]), name(n.sent[1]))
})
test('no Wikipedia, no decision: asked again next time', async () => {
  const t = table(), off = net({ wiki: false }), on = net(); COMMON.forEach(s => t.add(s))
  assert.deepEqual(await go(t, off), { sent: 0 }); assert.deepEqual(t.state(), {}); assert.deepEqual(await go(t, on), { sent: 5 })
})
test('off without a token, and the token goes nowhere but the upload', async () => {
  const t = table(), n = net(); COMMON.forEach(s => t.add(s))
  assert.equal((await go(t, n, { token: undefined })).off, true); assert.equal(n.sent.length, 0); assert.deepEqual(t.state(), {})
  const seen = []; await go(t, { get: (u, o = {}) => { if (JSON.stringify(o.headers || {}).includes('secret-token')) seen.push(String(u)); return n.get(u, o) } })
  assert.deepEqual(seen, ['https://hub.test/api/datasets/a/b/commit/main']); assert(!JSON.stringify(n.files).includes('secret-token'))
})
test('a page of another shape stops the upload', () => { for (const c of ['# no header', CARD.replace('configs:', 'other:'), CARD.replace('pretty_name: X', 'dataset_info:\n  x: 1')]) assert.throws(() => withPeople(c)) })
test('the text players see and the text the upload needs are the same one', () => assert.equal(TERMS, AGREED))
test('a person goes up only when the player said it is a public one', () => {
  const { q, options } = NEXT['A person, god, spirit or character'], is = a => close([Q(q, a)])
  assert.deepEqual(options.map(is), [false, true, false, false]); for (const a of ['Not sure', 'None of these', 'Several of these']) assert(is(a))
})
test('odd secrets', async () => {
  const { get } = net(), is = async l => known(l, get)
  assert.deepEqual(await is(['', 'x'.repeat(61), 'a|b', 'me', '0812345678', 'talk:volcano']), Array(6).fill(false))
  assert.deepEqual(await is(['Pikachu', 'brolly', 'the volcano', 'John Smith', 'nonesuch']), [true, true, true, false, false])
  assert(close([{ a: 'My cat' }]) && !close([{ a: 'Elsewhere in my home' }, { a: 'Volcanic rock' }]))
})
test('many secrets, few requests, 50 titles at most in each', async () => {
  const t = table(), n = net(); for (let i = 0; i < 40; i++) t.add('a teapot ' + i); COMMON.forEach(s => t.add(s))
  assert.deepEqual(await go(t, n), { sent: 5 }); assert.equal(n.asked.length, 3); assert(n.asked.every(x => x <= 50))
})
