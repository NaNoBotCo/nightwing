// Model access, on the server only. Swap providers here; the planner sees ask() and nothing else.
// DeepSeek and GLM allow 20 requests a minute per model for the whole account; Mistral 300 (limits page, 2026-12-24).
export const MODELS = {
  quick: '@cf/deepseek-ai/deepseek-v4.1-flash-1214',
  deep: '@cf/deepseek-ai/deepseek-v4.1-flash-1214',
  hard: '@cf/zai-org/glm-5.3', // reasons for about 6 s; DeepSeek, gpt-oss and Qwen ran past 35 s on the same turn
  second: '@cf/mistralai/mistral-small-3.1-24b-instruct', // the second opinion comes from another family
  spare: '@cf/mistralai/mistral-small-3.1-24b-instruct',
}
// USD per million tokens, Workers AI catalogue, read 2026-12-24
const PRICE = { [MODELS.quick]: [.3, 1.2], [MODELS.spare]: [.351, .555], [MODELS.hard]: [1.4, 4.4], '@cf/openai/gpt-oss-120b': [.35, .75] }
export const cost = (model, u) => { const [i, o] = PRICE[model] || [1.4, 4.4]; return ((u?.prompt_tokens || 0) * i + (u?.completion_tokens || 0) * o) / 1e6 }

const body = (model, { system, user, schema, max, temperature, tier }) => ({
  model, temperature, stream: false,
  max_tokens: max + (tier === 'hard' ? 3000 : 200),
  messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  response_format: { type: 'json_schema', json_schema: { name: 'moth', schema } },
  ...(model.includes('/mistral') ? {} : tier === 'hard' ? { reasoning_effort: 'low' } : { chat_template_kwargs: { thinking: false, enable_thinking: false } }), // Mistral refuses the field
})

// run(model, body, signal) → an OpenAI-shaped completion
export function asker(run, { models = MODELS, timeout = 20000, patience = 25000, onUse = () => {} } = {}) {
  return async job => {
    const model = models[job.tier] || models.quick, t = Date.now()
    const signal = AbortSignal.timeout(job.tier === 'hard' ? Math.max(timeout, patience) : timeout)
    let ok = false, usage, why
    try {
      const r = await Promise.race([
        run(model, body(model, job), signal),
        new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('timeout')))),
      ])
      usage = r?.usage
      const c = r?.choices?.[0]?.message?.content ?? r?.response
      if (!c) throw new Error('empty reply')
      ok = true
      return c
    } catch (e) { why = String(e?.message || e).slice(0, 90); throw e } finally { onUse({ model, ms: Date.now() - t, ok, why, usage, usd: cost(model, usage) }) }
  }
}

export const viaBinding = ai => (model, { model: _, ...b }, signal) => ai.run(model, b, { signal })

export const viaHttp = (url, token, fixed) => async (model, b, signal) => {
  const r = await fetch(url, {
    method: 'POST', redirect: 'manual', signal,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ ...b, model: fixed || model }),
  })
  if (!r.ok) throw new Error('model answered ' + r.status)
  return r.json()
}
