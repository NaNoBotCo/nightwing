// For original/resilience.mjs: node original/resilience.mjs bench/adapter.mjs
// PLANNER=first runs the first build's planner on the same model, for comparison.
import { asker, viaHttp, MODELS } from '../src/provider.mjs'
import { pace } from './pace.mjs'
import * as now from '../src/mind.mjs'
import * as first from '../original/Nightwing/dist/mind.mjs'
const { CLOUDFLARE_ACCOUNT_ID: acct, CLOUDFLARE_API_TOKEN: tok, PLANNER } = process.env
const run = pace(viaHttp(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1/chat/completions`, tok), 1.2)
const ask = asker(run)
const call = async (system, user, temperature, max_tokens) => (await run(MODELS.quick, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature, max_tokens, response_format: { type: 'json_object' }, chat_template_kwargs: { thinking: false } }, null)).choices[0].message.content
export async function probe(history) {
  const go = force => PLANNER === 'first' ? first.decide(call, history, [], force) : now.decide(ask, history, {}, force)
  const [turn, end] = await Promise.all([go(false), go(true)]) // two separate forks of the same history
  return { question: turn.q || 'guessed: ' + turn.guess, guess: end.guess }
}
