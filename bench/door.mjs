// The way to a model for the command-line tools. Any address that speaks Chat Completions will do.
//   Cloudflare:  CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN
//   elsewhere:   MODEL_URL (full address), MODEL, and MODEL_KEY if it wants one
import { viaHttp } from '../src/provider.mjs'
export function door(env = process.env) {
  if (env.MODEL_URL) return viaHttp(env.MODEL_URL, env.MODEL_KEY, env.MODEL)
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) throw new Error('Set MODEL_URL and MODEL, or CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.')
  return viaHttp(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`, env.CLOUDFLARE_API_TOKEN)
}
