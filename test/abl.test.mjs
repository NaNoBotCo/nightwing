import test from 'node:test'
import assert from 'node:assert/strict'
import { ensureReview, reviewCycle, REVIEW_KEY } from '../src/abl.mjs'
import { lessons, branches } from '../src/lessons.mjs'
import { OPENER, NEXT } from '../src/mind.mjs'

function store(alarm = null) {
  const data = new Map()
  return { get: async k => data.get(k), put: async (k, v) => data.set(k, structuredClone(v)), getAlarm: async () => alarm, setAlarm: async at => { alarm = at } }
}
const hour = 3600000, now = 100 * hour
test('watchdog repairs missing and overdue alarms without moving healthy alarms or waking empty memory', async () => {
  const s = store()
  assert.equal(await ensureReview({ storage: s, hasWork: () => false, now }), false)
  assert.equal(await ensureReview({ storage: s, hasWork: () => true, now }), true)
  assert.equal(await s.getAlarm(), now + 60000)
  assert.equal(await ensureReview({ storage: s, hasWork: () => true, now }), false)
  assert.equal(await ensureReview({ storage: s, hasWork: () => true, now: now + 2 * hour }), true)
})
test('failed review rearms before work and records failure; subsequent review can recover', async () => {
  const s = store(), args = { storage: s, hasWork: () => true, now: () => now }
  const failed = await reviewCycle({ ...args, work: async () => { assert.equal(await s.getAlarm(), now + 24 * hour); throw new Error('private secret') } })
  assert.equal(failed.status, 'failed'); assert.equal(failed.failures, 1)
  assert(!JSON.stringify(await s.get(REVIEW_KEY)).includes('private secret'))
  const recovered = await reviewCycle({ ...args, work: async () => 'accepted' })
  assert.equal(recovered.runs, 2); assert.equal(recovered.accepted, 1); assert.equal(recovered.lastChangeAt, now)
  const rejected = await reviewCycle({ ...args, work: async () => 'rejected' })
  assert.equal(rejected.accepted, 1); assert.equal(rejected.rejected, 1)
})
test('no evidence or budget deferral is not counted as a learned question', async () => {
  const s = store(), args = { storage: s, hasWork: () => true, now: () => now }
  for (const status of ['no_eligible_branch', 'budget_deferred', 'trial_deferred']) {
    const r = await reviewCycle({ ...args, work: async () => status })
    assert.equal(r.status, status); assert.equal(r.accepted, 0); assert.equal(r.lastChangeAt, null)
  }
})
test('known-secret lessons stop at a typed answer; unchecked dynamic questions cannot leak into lore', () => {
  const privateText = 'my aunt at 14 Private Road'
  const q = { q: OPENER.q, a: 'A thing or a creature' }
  const late = { q: 'Does ' + privateText + '?', a: 'Not sure', wrong: true }
  const r = { secret: 'a dog', personal: 0, log: [q, { q: 'Where?', a: privateText, own: true }, late] }
  const l = lessons([r, r, r]); assert(!JSON.stringify(l).includes(privateText))
  assert.equal(l.known[0].times, 3); assert.deepEqual(l.known[0].runs[0], [[q.q, q.a]])
  assert(!JSON.stringify(lessons(Array(5).fill({ personal: 1, secret: privateText, log: [late] }))).includes(privateText))
  const start = [q, { q: NEXT[q.a].q, a: 'Lifeless, but natural' }, { q: NEXT['Lifeless, but natural'].q, a: 'Something the body makes' }]
  assert.equal(branches(['sweat', 'tears', 'earwax', 'a burp'].map(secret => ({ personal: 0, secret, log: [...start, { q: 'Where?', a: privateText, own: true }, late] }))).length, 0)
})
