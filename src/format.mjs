// One round as one line of JSON. The fields are described in FORMAT.md.
export const FORMAT = 'nightwing-round/1'
export const MISSED = new Set(['None of these', 'Neither', 'Wrong premise']) // the question had no true choice ("Wrong premise" in the first version)
export const turn = (t, i) => t.q !== undefined
  ? { n: i + 1, kind: 'question', text: t.q, options: t.options || [], answer: t.a, missed: !!t.wrong, verdict: null }
  : { n: i + 1, kind: 'guess', text: t.guess, options: [], answer: null, missed: false, verdict: t.hit ? 'exact' : t.close ? 'close' : 'wrong' }

// A saved round → a row for publishing, or null when it has to stay home. full: the owner's own copy, nothing left out.
// id: a fingerprint of the round's own id.
export function toRow(r, { full = false, id } = {}) {
  if (!full && !(r.source === 'person' && r.terms >= 2 && r.secret && r.personal === 0)) return null
  const typed = r.log.findIndex(t => t.own), cut = !full && typed >= 0, log = cut ? r.log.slice(0, typed) : r.log // later questions may repeat what was typed
  return { format: FORMAT, id, source: r.source, run: r.build, month: new Date(r.at).toISOString().slice(0, 7), result: r.how, secret: r.secret || null, turns: r.log.length, solved_at: r.how === 'solved' ? r.log.length : null, cut, log: log.map(turn) }
}

// What is wrong with a row, in words. [] when it is fine.
const text = v => typeof v === 'string' && v.length > 0
const ROW = { format: v => v === FORMAT, id: v => /^[0-9a-f]{16}$/.test(v), source: v => v === 'person' || v === 'machine', run: text, month: v => /^\d{4}-\d\d$/.test(v), result: v => ['solved', 'quit', 'left', 'stopped'].includes(v), secret: v => v === null || text(v), turns: v => Number.isInteger(v) && v > 0, solved_at: v => v === null || Number.isInteger(v), cut: v => typeof v === 'boolean', log: v => Array.isArray(v) }
const TURN = { n: Number.isInteger, kind: v => v === 'question' || v === 'guess', text, options: v => Array.isArray(v) && v.every(text), answer: v => v === null || text(v), missed: v => typeof v === 'boolean', verdict: v => [null, 'exact', 'close', 'wrong'].includes(v) }
const against = (o, shape, at) => [...Object.keys(shape).filter(k => !(k in o) || !shape[k](o[k])).map(k => `${at}${k} is missing or wrong`), ...Object.keys(o).filter(k => !(k in shape)).map(k => `${at}${k} is not in the format`)]
export function check(row) {
  const bad = against(row, ROW, ''); if (!Array.isArray(row.log)) return bad
  row.log.forEach((t, i) => { bad.push(...against(t, TURN, `turn ${i + 1}: `)); if (t.n !== i + 1) bad.push(`turn ${i + 1}: out of order`); if (t.kind === 'question' ? t.answer === null || t.verdict !== null : t.answer !== null || t.verdict === null) bad.push(`turn ${i + 1}: answer and verdict do not go with ${t.kind}`) })
  if (row.cut ? row.log.length >= row.turns : row.log.length !== row.turns) bad.push('turns and log disagree')
  if ((row.result === 'solved') !== (row.solved_at !== null)) bad.push('result and solved_at disagree')
  return bad
}
