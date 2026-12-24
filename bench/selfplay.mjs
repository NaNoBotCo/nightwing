// Machine players against the moth, to compare builds. These figures are not human results.
//   node bench/selfplay.mjs --set <name of bench/secrets-*.json> [--n 10] [--from 0] [--step 1] [--arm moth|chat] [--max 40] [--par 5] [--usd 0.40] [--out file]
//   --lessons lessons.json plays with what earlier rounds taught (tools/lessons.mjs makes the file)
import { readFile, writeFile } from 'node:fs/promises'
import { decide, unpack, SHELVES } from '../src/mind.mjs'
import { asker, cost, MODELS } from '../src/provider.mjs'
import { pace } from './pace.mjs'
import { door } from './door.mjs'
import { remembered } from '../src/lessons.mjs'
import { PLAYER, SCHEMA, prompt as seat, tap } from './player.mjs'
import { looker } from '../src/lookup.mjs'
const look = looker(), now = new Date().toISOString().slice(0, 10)
import { ritual } from '../public/original/ritual.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const http = door(), lore = arg('lessons') ? JSON.parse(await readFile(arg('lessons'), 'utf8')) : undefined, rps = +arg('rps', 2.4)
// DeepSeek starts refusing at about two calls a second, and then the spare model plays: not what one player gets.
const main = pace(http, Math.min(rps * .5, 1.5)), others = pace(http, rps * .5), run = (m, ...a) => (m === MODELS.quick ? main : others)(m, ...a)
const max = +arg('max', 40), cap = +arg('usd', .4), arm = arg('arm', 'moth'), set = arg('set', 'dev')
let usd = 0, mothUsd = 0; const waits = [], served = {}
const ask = asker(run, { timeout: 120000, patience: 120000, onUse: u => { usd += u.usd; mothUsd += u.usd; const m = u.model.split('/').pop().split('-')[0] + (u.ok ? '' : ' failed'); served[m] = (served[m] || 0) + 1 } })
async function side(system, user, schema) { // the player's seat, a different model family
  for (let i = 0; i < 3; i++) try {
    const r = await run(PLAYER, { model: PLAYER, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 2500, temperature: .2, reasoning_effort: 'medium', response_format: { type: 'json_schema', json_schema: { name: 'p', schema } } }, AbortSignal.timeout(45000))
    usd += cost(PLAYER, r.usage)
    return unpack(r.choices[0].message.content)
  } catch (e) { if (i === 2) throw e }
}
const answer = (secret, detail, q, options) => side(seat(secret, detail), JSON.stringify({ question: q, choices: options.map((x, i) => i + ': ' + x) }), SCHEMA).then(r => tap(r, options, 'new'))
const judge = (secret, detail, guess) => side(
  `Judge a guess strictly. Secret: ${secret} (${detail}). "exact": a person who had chosen this secret would say "yes, that is it". The note in brackets only tells it from its neighbours; the guess need not mention it, and another common name for the same thing is exact. "close": same family but the wrong member, or too general or too loose. "wrong": anything else.`,
  JSON.stringify({ guess }), { type: 'object', properties: { verdict: { type: 'string', enum: ['exact', 'close', 'wrong'] } }, required: ['verdict'] }).then(r => r.verdict)

async function moth([secret, detail]) {
  const log = []; let ideas = [], cast, news = [], run, plain, more = {}
  while (log.length < max) {
    if (usd > cap) return { secret, stopped: 'budget', turns: log.length, log }
    const t0 = Date.now(), t = await decide(ask, log, { ideas, cast, news, run, plain, ...more }, false, { look, today: now, lore, recall: remembered })
    cast = t.cast; waits.push({ ms: Date.now() - t0, deep: t.deep }); ideas = t.ideas; news = t.news; run = t.run; plain = t.plain; more = { look: t.look, facts: t.facts, cut: t.cut }
    if (t.guess) {
      const v = await judge(secret, detail, t.guess)
      if (v === 'exact') return { secret, solved: log.length + 1, guess: t.guess, misses: log.filter(x => x.guess).map(x => x.guess), log }
      log.push({ guess: t.guess, close: v === 'close', sure: t.sure, pool: ideas }); continue
    }
    const a = await answer(secret, detail, t.q, t.options)
    log.push({ q: t.q, options: t.options, ...a, lead: ideas[0], sure: t.sure, pool: ideas, news, plain, look: t.look, facts: t.facts?.length })
  }
  return { secret, solved: null, turns: log.length, misses: log.filter(x => x.guess).map(x => x.guess), log }
}
// The copied chat prompt on the same model, for comparison: 25 answers, one guess.
async function chat([secret, detail]) {
  const m = [{ role: 'system', content: ritual + '\nReply as JSON: {"q":"...","options":["..."]} for a question, or {"guess":"..."} for the final guess.' }, { role: 'user', content: 'Start.' }], log = []
  for (;;) {
    if (usd > cap) return { secret, stopped: 'budget', turns: log.length }
    if (log.length >= 25) m.push({ role: 'user', content: 'That was 25 answers. Make your one guess now.' })
    let r
    for (let i = 0; i < 3; i++) try {
      const c = await run(MODELS.quick, { model: MODELS.quick, messages: m, max_tokens: 400, temperature: .6, chat_template_kwargs: { thinking: false }, response_format: { type: 'json_object' } }, AbortSignal.timeout(30000))
      usd += cost(MODELS.quick, c.usage); mothUsd += cost(MODELS.quick, c.usage); r = unpack(c.choices[0].message.content); break
    } catch (e) { if (i === 2) throw e }
    m.push({ role: 'assistant', content: JSON.stringify(r) })
    if (r.guess || log.length >= 25) { const g = r.guess || r.q || ''; const v = await judge(secret, detail, g); return { secret, solved: v === 'exact' ? log.length + 1 : null, guess: g, verdict: v, turns: log.length } }
    const said = (await answer(secret, detail, r.q, r.options || [])).a
    log.push({ q: r.q, a: said }); m.push({ role: 'user', content: said })
  }
}
// a secret that is itself a word on a shelf would be handed to the moth, so it sits out
const shelved = name => new RegExp(`\\b${name.toLowerCase().replace(/^(a|an|the|my) /, '').replace(/[^a-z ]/g, '.')}s?\\b`).test(SHELVES.join('; ').toLowerCase())
const all = JSON.parse(await readFile(new URL(`./secrets-${set}.json`, import.meta.url), 'utf8')), from = +arg('from', 0), step = +arg('step', 1), list = all.filter((_, i) => i >= from && (i - from) % step === 0 && !shelved(all[i][0])).slice(0, +arg('n', all.length))
const res = []; let i = 0
await Promise.all(Array.from({ length: +arg('par', 5) }, async () => {
  while (i < list.length) {
    const s = list[i++]
    let r; try { r = await (arm === 'chat' ? chat : moth)(s) } catch (e) { r = { secret: s[0], error: e.message } }
    res.push(r)
    console.log(r.error ? 'ERR ' : r.stopped ? 'STOP' : r.solved ? String(r.solved).padStart(4) : '   —', r.secret, '|', r.guess || '', r.misses?.length ? '| missed: ' + r.misses.join(' · ') : '', r.error || r.verdict || '')
  }
}))
const done = res.filter(r => !r.error && !r.stopped), at = n => done.filter(r => r.solved && r.solved <= n).length
const w = waits.map(x => x.ms).sort((a, b) => a - b), dw = waits.filter(x => x.deep).map(x => x.ms).sort((a, b) => a - b), pc = (a, p) => a.length ? (a[Math.floor((a.length - 1) * p)] / 1000).toFixed(1) + 's' : '-'
const sum = { arm, set, model: MODELS, rounds: done.length, errors: res.filter(r => r.error).length, stopped: res.filter(r => r.stopped).length, by11: at(11), by24: at(24), ever: at(999), turn_median: pc(w, .5), turn_p95: pc(w, .95), deep_median: pc(dw, .5), deep_p95: pc(dw, .95), served, moth_usd_per_round: +(mothUsd / Math.max(1, res.length)).toFixed(4), usd_total: +usd.toFixed(3) }
console.log(JSON.stringify(sum))
if (arg('out')) await writeFile(arg('out'), JSON.stringify({ sum, res }, null, 1))
