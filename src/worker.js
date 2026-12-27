// Nightwing's server. The browser sends moves; prompts, counts and scoring stay here.
import { DurableObject } from 'cloudflare:workers'
import { Round, Refused } from './round.mjs'
import { asker, viaBinding, viaHttp } from './provider.mjs'
import { looker } from './lookup.mjs'
import { lessons, common, branches, trial } from './lessons.mjs'
import { publish, SHARED } from './publish.mjs'
import { ensureReview, reviewCycle, REVIEW_KEY } from './abl.mjs'

const IDLE = 3 * 3600e3 // a round left alone this long is closed, saved and cleared from the table
const KEEP = 90 * 86400e3 // saved rounds go after this
const BUILD = 'game-4' // goes with every saved round; a change to the questions or the planner takes a new number
const enc = new TextEncoder()
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const today = () => new Date().toISOString().slice(0, 10)

async function mac(secret, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)))
}
// Compares digests, so length and position of a mismatch do not show in the timing.
async function same(a, b, secret) {
  const [x, y] = await Promise.all([mac(secret, 'cmp:' + a), mac(secret, 'cmp:' + b)])
  let d = 0
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i)
  return d === 0
}
async function seat(req, env) {
  const [, id, sig] = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)nw=([a-f0-9]{32})\.([a-f0-9]{64})/) || []
  return id && await same(sig, await mac(env.OWNER_KEY, 'seat:' + id), env.OWNER_KEY) ? id : null
}
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } })

export default {
  // Independent watchdog; it never runs a model or reads transcripts.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(env.MEMORY.get(env.MEMORY.idFromName('all'), { locationHint: 'apac' }).ensureReview())
  },
  async fetch(req, env) {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) {
      const r = await env.ASSETS.fetch(req), h = new Headers(r.headers)
      h.set('X-Robots-Tag', 'noindex, nofollow'); h.set('Referrer-Policy', 'no-referrer'); h.set('X-Content-Type-Options', 'nosniff')
      if (!url.pathname.startsWith('/original')) h.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
      return new Response(r.body, { status: r.status, headers: h })
    }
    if (!env.OWNER_KEY) return json({ say: 'OWNER_KEY is not set on this server.' }, 503)
    try {
      if (req.method === 'POST') {
        if (req.headers.get('Origin') !== url.origin || !(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ say: 'Refused.' }, 403)
        if (+(req.headers.get('Content-Length') || 0) > 2000) return json({ say: 'Too long.' }, 413)
      }
      const input = req.method === 'POST' ? await req.json().catch(() => ({})) : {}

      if (url.pathname === '/api/enter' && req.method === 'POST') {
        const { success } = await env.RL_ENTER.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })
        if (!success) return json({ say: 'Too many tries. Wait a minute.' }, 429)
        if (typeof input.key !== 'string' || !await same(input.key, env.OWNER_KEY, env.OWNER_KEY)) return json({ say: 'That link does not open this door.' }, 401)
        const id = await seat(req, env) || hex(crypto.getRandomValues(new Uint8Array(16)))
        return json({ ok: true }, 200, { 'Set-Cookie': `nw=${id}.${await mac(env.OWNER_KEY, 'seat:' + id)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` })
      }

      const id = await seat(req, env)
      if (!id) return json({ say: 'Open Nightwing from its private link.', closed: true }, 401)
      if (url.pathname === '/api/score' && req.method === 'GET') {
        const [score, learned] = await Promise.all([env.PURSE.get(env.PURSE.idFromName(env.TALLY || 'all')).score(), env.MEMORY.get(env.MEMORY.idFromName('all'), { locationHint: 'apac' }).counts().catch(() => null)])
        return json({ ...score, learned })
      }
      if (url.pathname !== '/api/round' || !['GET', 'POST'].includes(req.method)) return json({ say: 'Not here.' }, 404)

      const { success } = await env.RL_MOVE.limit({ key: id })
      if (!success) return json({ say: 'Too fast for the moth. Wait a few seconds.' }, 429)
      const round = env.ROUND.get(env.ROUND.idFromName(id), { locationHint: 'apac' })
      const r = req.method === 'GET' ? await round.peek() : await round.move(input)
      return json(r.body, r.status)
    } catch (e) {
      console.error(JSON.stringify({ at: 'worker', error: e?.name, message: String(e?.message).slice(0, 120) }))
      return json({ say: 'The thread broke. Your answers are still here.', retry: true }, 502)
    }
  },
}

const caller = (ctx, env, purse, at) => asker(env.MODEL_URL ? viaHttp(env.MODEL_URL, env.MODEL_KEY, env.MODEL) : viaBinding(env.AI), {
  timeout: +(env.CALL_MS || 20000),
  onUse: u => { // figures only; no question, answer or guess goes to the log
    console.log(JSON.stringify({ at, model: u.model, ms: u.ms, ok: u.ok, why: u.why, in: u.usage?.prompt_tokens, out: u.usage?.completion_tokens, usd: +u.usd.toFixed(6) }))
    ctx.waitUntil(purse.add(u.usd, u.ok))
  },
})

export class RoundRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.purse = env.PURSE.get(env.PURSE.idFromName(env.TALLY || 'all'), { locationHint: 'apac' })
    const kv = ctx.storage
    this.memory = env.MEMORY.get(env.MEMORY.idFromName('all'), { locationHint: 'apac' })
    this.look = looker({ get: (...a) => fetch(...a), onUse: u => console.log(JSON.stringify({ at: 'lookup', ...u })) }) // figures only here too
    this.round = new Round({
      look: this.look,
      store: { get: () => kv.get('round'), put: async s => { await kv.put('round', s); await kv.setAlarm(Date.now() + IDLE) }, clear: () => kv.deleteAll() },
      ask: caller(ctx, env, this.purse, 'model'),
      // A round never waits on the memory for long, and never fails with it.
      keep: async r => { try { await this.memory.save(r) } catch (e) { console.error(JSON.stringify({ at: 'save', error: e?.name })); return false } },
      lore: async () => { if (this.lore === undefined) this.lore = await Promise.race([this.memory.lore(), new Promise(f => setTimeout(f, 1500, null))]).catch(() => null); return this.lore },
      spend: async () => { if (!await this.purse.open()) throw new Refused(429, 'The moth has flown enough today. It wakes at midnight UTC.') },
    })
  }
  async peek() { await this.round.state(); return { status: 200, body: this.round.view() } }
  async move(m) {
    const t = Date.now()
    try {
      const before = (await this.round.state())?.over
      if (m.do === 'start') this.lore = undefined // the latest lessons
      const body = await this.round.act({ do: String(m.do), seq: m.seq, pick: m.pick, own: m.own, is: m.is, terms: m.terms, machine: m.machine })
      if (m.do === 'start') { this.ctx.waitUntil(this.purse.mark('start')); this.ctx.waitUntil(this.look.warm().catch(() => {})) }
      if (!before && body.phase === 'over') this.ctx.waitUntil(this.purse.mark(body.result, body.turns))
      console.log(JSON.stringify({ at: 'move', do: String(m.do).slice(0, 10), phase: body.phase, turns: body.turns, ms: Date.now() - t }))
      return { status: 200, body }
    } catch (e) {
      if (e instanceof Refused) return { status: e.code, body: { say: e.message, retry: e.code === 429 } }
      console.error(JSON.stringify({ at: 'round', error: e?.name, message: String(e?.message).slice(0, 120), ms: Date.now() - t }))
      return { status: 502, body: { say: 'The thread broke. Your answers are still here.', retry: true, turns: this.round.st?.log.length } }
    }
  }
  async alarm() { await this.round.forget() }
}

// The day's spend and a tally of when rounds were solved. Counts only.
export class Purse extends DurableObject {
  async spent() { return (await this.ctx.storage.get('usd:' + today())) || 0 }
  async open() { return ((await this.ctx.storage.get('usd:' + today())) || 0) < +(this.env.DAY_USD || 1) }
  async add(usd, ok) {
    const d = today(), s = this.ctx.storage
    await s.put('usd:' + d, ((await s.get('usd:' + d)) || 0) + (usd || 0))
    const c = (await s.get('calls')) || { ok: 0, failed: 0 }
    c[ok ? 'ok' : 'failed']++
    await s.put('calls', c)
  }
  async mark(what, turn) {
    const t = (await this.ctx.storage.get('tally')) || { start: 0, quit: 0, at: {} }
    if (what === 'solved') t.at[turn] = (t.at[turn] || 0) + 1; else t[what] = (t[what] || 0) + 1
    await this.ctx.storage.put('tally', t)
  }
  async score() {
    const s = this.ctx.storage, t = (await s.get('tally')) || { start: 0, quit: 0, at: {} }
    const by = n => Object.entries(t.at).reduce((a, [k, v]) => +k <= n ? a + v : a, 0)
    return { rounds: t.start, solved: by(Infinity), by11: by(11), by24: by(24), quit: t.quit, calls: (await s.get('calls')) || { ok: 0, failed: 0 }, usd_today: +((await s.get('usd:' + today())) || 0).toFixed(4), usd_day_limit: +(this.env.DAY_USD || 1) }
  }
}

// The saved rounds and what they teach. Tables, so they can be read and deleted in the dashboard: Durable Objects,
// nightwing Memory, Data Studio, name "all". Counts leave this object; secrets leave it only as ideas for the planner.
export class Memory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rounds (id TEXT PRIMARY KEY, at INTEGER, build TEXT, source TEXT, terms INTEGER, how TEXT, turns INTEGER, secret TEXT, told INTEGER, personal INTEGER, log TEXT);
      CREATE TABLE IF NOT EXISTS learned (path TEXT PRIMARY KEY, at INTEGER, q TEXT, options TEXT, score_before REAL, score_after REAL);
      CREATE TABLE IF NOT EXISTS tried (path TEXT PRIMARY KEY, at INTEGER, rounds INTEGER, result TEXT);
      ${SHARED}`)
    this.purse = env.PURSE.get(env.PURSE.idFromName(env.TALLY || 'all'), { locationHint: 'apac' })
    this.ask = caller(ctx, env, this.purse, 'review')
  }
  all() { return this.sql.exec("SELECT * FROM rounds WHERE at > ? AND source = 'person' ORDER BY at DESC LIMIT 600", Date.now() - KEEP).toArray().map(r => ({ ...r, log: JSON.parse(r.log) })) }
  learned() { return this.sql.exec('SELECT * FROM learned').toArray().map(l => ({ ...l, options: JSON.parse(l.options) })) }

  // personal: 1 unchecked, 0 common, 2 checked but private/noncommon.
  async save(r) {
    this.sql.exec('INSERT OR REPLACE INTO rounds VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', r.id, r.at, BUILD, r.source, r.terms, r.how, r.log.length, r.secret, +!!r.told, 1, JSON.stringify(r.log))
    this.made = null
    if (r.secret && r.source === 'person') this.ctx.waitUntil((async () => {
      // Check the learning budget before starting a classification; a call already in flight can still finish.
      if (await this.purse.spent() < +(this.env.DAY_USD || 1) / 2) await this.sort(r.id, r.secret)
    })().catch(() => {}))
    await this.ensureReview(+(this.env.REVIEW_MS || 600e3))
  }
  async sort(id, secret) {
    try { const isCommon = await common(this.ask, secret); this.sql.exec('UPDATE rounds SET personal = ? WHERE id = ? AND secret = ? AND personal = 1', isCommon ? 0 : 2, id, secret); this.made = null } catch {}
  }
  lore() { return this.made ??= lessons(this.all(), this.learned()) }
  hasWork() { return this.sql.exec('SELECT COUNT(*) n FROM rounds').one().n > 0 }
  ensureReview(delay) { return ensureReview({ storage: this.ctx.storage, hasWork: () => this.hasWork(), delay }) }
  async counts() {
    const l = this.lore()
    const active = this.sql.exec("SELECT COUNT(*) n, MAX(at) newest, SUM(CASE WHEN secret != '' AND personal = 1 THEN 1 ELSE 0 END) pending FROM rounds WHERE source = 'person' AND at > ?", Date.now() - KEEP).one()
    return { rounds: active.n, lastSavedAt: active.newest, pending: active.pending || 0,
      secrets: l.known.length, added: Object.keys(l.next).length, dropped: l.dropped.length + l.duds.length,
      tired: l.tired.length, review: await this.ctx.storage.get(REVIEW_KEY) || { status: 'not_yet_run' },
      nextReviewAt: await this.ctx.storage.getAlarm() }
  }

  // Off until HF_REPO and the secret HF_TOKEN are there. A failed upload waits a day and sends the same file again.
  async share() {
    try { const r = await publish({ sql: this.sql, repo: this.env.HF_REPO, token: this.env.HF_TOKEN, base: this.env.HF_BASE }); if (r.sent) console.log(JSON.stringify({ at: 'publish', sent: r.sent })) }
    catch (e) { console.error(JSON.stringify({ at: 'publish', error: e?.name, message: String(e?.message).slice(0, 80) })) }
  }

  // Once a day while rounds come in: run and record review even if no improvement is found.
  async alarm() {
    const result = await reviewCycle({
      storage: this.ctx.storage, hasWork: () => this.hasWork(), interval: +(this.env.REVIEW_MS || 86400e3),
      work: () => this.review(),
    })
    console.log(JSON.stringify({ at: 'abl', status: result.status, runs: result.runs, accepted: result.accepted, rejected: result.rejected }))
  }
  async review() {
    this.sql.exec('DELETE FROM rounds WHERE at <= ?', Date.now() - KEEP); this.sql.exec('DELETE FROM shared WHERE at <= ?', Date.now() - KEEP); this.made = null
    for (const q of this.lore().dropped) this.sql.exec('DELETE FROM learned WHERE q = ?', q)
    this.made = null
    if (!this.hasWork()) { await this.ctx.storage.deleteAlarm(); return 'no_data' }
    const half = +(this.env.DAY_USD || 1) / 2, open = async () => await this.purse.spent() < half
    for (const r of this.sql.exec("SELECT id, secret FROM rounds WHERE personal = 1 AND source = 'person' AND secret != '' ORDER BY at DESC LIMIT 10").toArray()) {
      if (!await open()) break
      await this.sort(r.id, r.secret)
    }
    await this.share()
    const rounds = this.all(), tried = new Map(this.sql.exec('SELECT * FROM tried').toArray().map(t => [t.path, t.rounds]))
    const b = branches(rounds, this.learned()).find(b => b.rounds.length >= (tried.get(b.path) || 0) + 2)
    if (!b) return 'no_eligible_branch'
    if (!await open()) return 'budget_deferred'
    const won = await trial(this.ask, b, { open })
    if (won === undefined) return 'trial_deferred'
    this.sql.exec('INSERT OR REPLACE INTO tried VALUES (?, ?, ?, ?)', b.path, Date.now(), b.rounds.length, won ? 'added' : 'no better')
    if (won) this.sql.exec('INSERT OR REPLACE INTO learned VALUES (?, ?, ?, ?, ?, ?)', won.path, Date.now(), won.q, JSON.stringify(won.options), won.before, won.after)
    this.made = null
    console.log(JSON.stringify({ at: 'trial', rounds: b.rounds.length, added: !!won, before: won?.before, after: won?.after }))
    return won ? 'accepted' : 'rejected'
  }
}
