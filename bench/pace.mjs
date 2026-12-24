// Spaces requests out. Cloudflare's API allows 1200 in five minutes for the whole account, live sites included.
export function pace(run, perSecond = 2.4) {
  let next = 0
  return async (...a) => {
    const now = Date.now(), at = Math.max(now, next)
    next = at + 1000 / perSecond
    if (at > now) await new Promise(r => setTimeout(r, at - now))
    return run(a[0], a[1], AbortSignal.timeout(30000))
  }
}
