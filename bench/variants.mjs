import { unpack, freshPrompt, FRESH } from '../src/mind.mjs'
const L = n => ({ type: 'array', items: { type: 'string' }, maxItems: n })
const S = (p) => ({ type: 'object', properties: p, required: Object.keys(p) })
const NAME = `The player of a guessing game silently chose one secret and answered questions about it by tapping the nearest choice. Work out what they had in mind.
"ideas": 12 secrets, best first. Each is something people know by name: the everyday word for it, or its proper name. Never describe. A name pieced together from the replies is no idea; find the known thing that such a description belongs to.
People tap fast. One or two replies in ten are careless, or meant another way than the question did. So the first 6 fit every reply, and the next 6 are better-known things that fit all but one or two.
Where the replies point to a kind of thing, name both the kind and its most famous members.
A guess marked Wrong is out. After "Close" look at its nearest neighbours.`
const say = (tier, system, schema, max, pick = r => r.ideas) => async ({ ask, said }) => pick(unpack(await ask({ system, user: said, schema, max, temperature: .7, tier }))) || []
const raw = (model, extra, max) => async ({ said }) => { // straight to a model, with its own reasoning
  const { CLOUDFLARE_ACCOUNT_ID: a, CLOUDFLARE_API_TOKEN: t } = process.env
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${a}/ai/v1/chat/completions`, { method: 'POST', signal: AbortSignal.timeout(80000), headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ model, max_tokens: max, messages: [{ role: 'system', content: NAME + '\nReply with JSON only: {"ideas":[...]}' }, { role: 'user', content: said }], response_format: { type: 'json_schema', json_schema: { name: 'p', schema: S({ ideas: L(12) }) } }, ...extra }) })
  if (!r.ok) throw new Error('status ' + r.status + ' ' + (await r.text()).slice(0, 60))
  return unpack((await r.json()).choices[0].message.content).ideas
}
export const VARIANTS = {
  glmLow: raw('@cf/zai-org/glm-5.3', { reasoning_effort: 'low' }, 3500),
  ossLow: raw('@cf/openai/gpt-oss-120b', { reasoning_effort: 'low' }, 2500),
  now: async ({ ask, log, said }) => unpack(await ask({ system: freshPrompt(log.length, false, false, log), user: said, schema: FRESH, max: 420, temperature: .95, tier: 'second' })).ideas,
  nowDeepSeek: async ({ ask, log, said }) => unpack(await ask({ system: freshPrompt(log.length, false, false, log), user: said, schema: FRESH, max: 420, temperature: .7, tier: 'quick' })).ideas,
  names: say('quick', NAME + '\nReply with JSON only.', S({ ideas: L(12) }), 420),
  readFirst: say('quick', NAME + '\nReply with JSON only. First "read": under 60 words, what the replies add up to in plain terms, and which one or two are the likeliest to be careless.', S({ read: { type: 'string' }, ideas: L(12) }), 560),
}
