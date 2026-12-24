// The player's seat: another model family, made to check every choice before it taps.
export const PLAYER = '@cf/openai/gpt-oss-120b'
const S = p => ({ type: 'object', properties: p, required: Object.keys(p) })
export const SCHEMA = S({ holds: { type: 'array', items: { type: 'integer' }, maxItems: 4 }, best: { type: 'integer' }, unknown: { type: 'boolean' } })
export const prompt = (secret, detail) => `You are an adult playing a guessing game. Your secret: ${secret} (${detail}). You know it well and answer truthfully about the secret itself, in the ordinary sense of the question.
Take the choices one at a time and ask: said of ${secret}, is this true? Being the nearest of a poor set does not make a choice true.
"holds": the indexes of the choices that are true of it. [] when none is, or when the question makes no sense for it.
"best": when several hold, the index of the one that is clearly the main one, or -1 when two or more are equally right.
"unknown": true only if a well-informed person could not tell.`
// kind 'new': several and none are buttons. kind 'old': wrong premise and not sure were.
export function tap(r, options, kind = 'new') {
  const holds = [...new Set((r.holds || []).filter(i => Number.isInteger(i) && i >= 0 && i < options.length))], two = options.length === 2
  if (holds.length === 1) return { a: options[holds[0]] }
  if (holds.length && (holds.includes(r.best) || kind === 'old')) return { a: options[holds.includes(r.best) ? r.best : holds[0]] }
  if (holds.length) return { a: two ? 'Both' : 'Several of these' }
  if (r.unknown || kind === 'old') return { a: 'Not sure' }
  return { a: two ? 'Neither' : 'None of these', wrong: true }
}
