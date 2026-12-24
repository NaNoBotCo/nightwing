// Facts the model may have wrong or never met: Wikipedia's search, and the month's news from its Current Events page.
// Free, no account. Sends a short phrase and nothing else; a slow or failed lookup is skipped.
const WIKI = 'https://en.wikipedia.org/w/api.php?', NAME = { 'User-Agent': 'word-game/1.0' }
const MONTHS = 'January February March April May June July August September October November December'.split(' ')
const plain = s => s.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const SMALL = new Set('that this with from have been does what when where which who whom whose still current currently latest recent news alive dead died 2024 2025 2026 2027'.split(' '))
export const terms = s => [...new Set((String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length > 3 && !SMALL.has(w)))]

export const lines = page => [...page.matchAll(/<li>((?:(?!<ul>|<li>)[\s\S])*?)<\/li>/g)].map(m => plain(m[1])).filter(s => s.length > 40).map(s => s.slice(0, 260))
export function inNews(all, phrase) {
  const want = terms(phrase); if (!want.length) return []
  const low = all.map(s => s.toLowerCase()), rare = want.filter(w => { const n = low.filter(s => s.includes(w)).length; return n && n <= 8 }) // "prime minister" alone matches half the news
  const need = want.length === 1 ? 1 : 2
  return all.map((s, i) => ({ s, n: want.filter(w => low[i].includes(w)).length, r: rare.some(w => low[i].includes(w)) })).filter(x => x.r && x.n >= need).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.s)
}

export function looker({ get = fetch, limit = 2500, now = () => new Date(), onUse = () => {} } = {}) {
  let news = { at: 0, all: [] }, loading = null
  const ask = async (q, cache) => {
    const r = await get(WIKI + new URLSearchParams({ format: 'json', formatversion: '2', ...q }), { headers: NAME, signal: AbortSignal.timeout(8000), ...(cache ? { cf: { cacheTtl: cache, cacheEverything: true } } : {}) })
    if (!r.ok) throw new Error('lookup ' + r.status)
    return r.json()
  }
  const month = async d => lines((await ask({ action: 'parse', prop: 'text', page: `Portal:Current_events/${MONTHS[d.getUTCMonth()]}_${d.getUTCFullYear()}` }, 21600)).parse?.text || '')
  const warm = () => {
    const d = now()
    if (d - news.at < 6 * 3600e3) return Promise.resolve()
    return loading ??= (async () => {
      const before = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
      const got = await Promise.allSettled([month(d), ...(d.getUTCDate() <= 10 ? [month(before)] : [])])
      const all = got.flatMap(x => x.status === 'fulfilled' ? x.value : [])
      if (all.length) news = { at: +d, all }
    })().finally(() => { loading = null })
  }
  const pages = async phrase => ((await ask({ action: 'query', generator: 'search', gsrsearch: phrase, gsrlimit: '3', prop: 'extracts|description', exintro: '1', explaintext: '1', exchars: '420', exlimit: '3' })).query?.pages || [])
    .sort((a, b) => a.index - b.index).map(p => `${p.title}${p.description ? ` (${p.description})` : ''}: ${plain(p.extract || '')}`.slice(0, 520))
  const look = async phrase => {
    const t = Date.now(), late = new Promise(f => setTimeout(f, limit)), or = p => Promise.race([p.catch(() => null), late.then(() => null)])
    const [wiki] = await Promise.all([or(pages(phrase)), or(warm())])
    const found = [...(wiki || []), ...inNews(news.all, phrase).map(s => 'In the news this month: ' + s)]
    onUse({ ok: !!wiki, ms: Date.now() - t, found: found.length })
    return found
  }
  return Object.assign(look, { warm })
}
