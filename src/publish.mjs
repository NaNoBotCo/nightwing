// Rounds by players → the public dataset, about once a day. No model here. The sorting call in lessons.mjs has already said
// "common"; this adds a second, stricter test with no judgement in it: the secret has to be the name of a known thing.
import { popular } from './mind.mjs'
import { toRow, check } from './format.mjs'

export const AGREED = 3 // the start-page text that says rounds are published by themselves, see TERMS in round.mjs
export const ENOUGH = 5, WAIT = 7 * 86400e3, LEAST = 3 // rounds in a batch, longest wait for one, turns in a round
const OWN = /\b(?:my|mine|our|ours|your|yours|his|her|their|me|us|you|i|myself|yourself)\b/i
const HOME = 'Elsewhere in my home' // where an ordinary thing is, nothing about the player
const BEING = 'What sort of being?', PUBLIC = ['A famous person', 'From a story, film or game', 'A god, spirit or ghost'] // a friend can share a name with someone known
// Do the answers touch the player's own life?
export const close = log => log.some(t => t.q === BEING && !PUBLIC.includes(t.a)) || log.some(t => t.a && t.a !== HOME && (OWN.test(t.a) || /\b(?:partner|spouse|wife|husband|relative|sibling|brother|sister|mother|father|parent|child|friend|colleague|neighbou?r)s?\b/i.test(t.a)))
const NAME = /same (?:term|name|title|word)|\b(?:given|family|first|last|personal|nick)[ -]?names?\b|\bsurnames?\b|\bname list\b|disambiguation/i
const NICE = { 'User-Agent': 'word-game/1.0' }

const AT_ONCE = 16 // three spellings each, and Wikipedia takes 50 titles in one request
// For each secret true, false, or null when Wikipedia does not answer. One request for all: it refuses quick single ones.
export async function known(secrets, get = fetch) {
  const said = secrets.map(x => {
    const s = String(x).replace(/\s+/g, ' ').trim()
    if (!s || s.length > 60 || OWN.test(s) || /[|#<>[\]{}_:/\\@]|\d{5}/.test(s)) return false
    if (popular(s)) return true
    const bare = s.replace(/^(?:an?|the|some)\s+/i, ''), big = bare.replace(/(^|\s)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase())
    return [...new Set([bare, s, big])]
  })
  const titles = [...new Set(said.filter(Array.isArray).flat())]; if (!titles.length) return said
  let good = null
  try {
    const r = await get('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'description|pageprops', ppprop: 'disambiguation', titles: titles.join('|') }), { headers: NICE, signal: AbortSignal.timeout(10000) })
    const q = r.ok ? (await r.json()).query : null
    if (Array.isArray(q?.pages)) {
      const to = l => new Map((l || []).map(x => [x.from, x.to])), tidy = to(q.normalized), moved = to(q.redirects)
      const fine = new Set(q.pages.filter(p => p.pageid && p.ns === 0 && !p.pageprops && !NAME.test(p.description || '')).map(p => p.title))
      good = t => { t = tidy.get(t) ?? t; for (let i = 0; i < 3 && moved.has(t); i++) t = moved.get(t); return fine.has(t) }
    }
  } catch {}
  return said.map(x => Array.isArray(x) ? good && x.some(good) : x)
}

const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 8192) o += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(o) }
export async function upload({ get = fetch, base, repo, token, files, summary }) {
  const body = [{ key: 'header', value: { summary, description: '' } }, ...files.map(f => ({ key: 'file', value: { content: b64(f.text), path: f.path, encoding: 'base64' } }))].map(x => JSON.stringify(x)).join('\n') + '\n'
  const r = await get(`${base}/api/datasets/${repo}/commit/main`, { method: 'POST', redirect: 'manual', headers: { ...NICE, Authorization: 'Bearer ' + token, 'Content-Type': 'application/x-ndjson' }, body, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error('the dataset answered ' + r.status)
}

// The dataset's page needs the new table named once. Types are spelled out: a batch with no solved round would otherwise pass for one with no numbers.
const TABLE = `- config_name: people
  data_files:
  - split: train
    path: data/people/*.jsonl
`
const INFO = `dataset_info:
- config_name: people
  features:
${['format', 'id', 'source', 'run', 'month', 'result', 'secret'].map(n => `  - name: ${n}\n    dtype: string\n`).join('')}  - name: turns
    dtype: int64
  - name: solved_at
    dtype: int64
  - name: cut
    dtype: bool
  - name: log
    list:
    - name: n
      dtype: int64
    - name: kind
      dtype: string
    - name: text
      dtype: string
    - name: options
      list: string
    - name: answer
      dtype: string
    - name: missed
      dtype: bool
    - name: verdict
      dtype: string
`
export function withPeople(card) { // the new text, or null when nothing has to change
  if (/^- config_name: people$/m.test(card)) return null
  if (!/^---\n[\s\S]*?^configs:\n[\s\S]*?^---$/m.test(card) || /^dataset_info:/m.test(card)) throw new Error('the dataset page has another shape')
  return card.replace(/^configs:\n([\s\S]*?)^---$/m, (_, rest) => `${INFO}configs:\n${rest}${TABLE}---`)
}

export const SHARED = "CREATE TABLE IF NOT EXISTS shared (id TEXT PRIMARY KEY, at INTEGER, state TEXT, batch TEXT);" // held | ready | sending | sent
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')

// sql: exec(query, ...values).toArray(). Safe to run twice: a batch keeps its name until it has arrived, so a repeat replaces it.
export async function publish({ sql, get = fetch, base = 'https://huggingface.co', repo, token, now = Date.now() }) {
  if (!repo || !token) return { sent: 0, off: true }
  const row = async r => toRow({ ...r, log: JSON.parse(r.log) }, { id: await hash(r.id) }), all = (q, ...a) => sql.exec(q, ...a).toArray()
  const fresh = all(`SELECT r.* FROM rounds r LEFT JOIN shared s ON s.id = r.id WHERE s.id IS NULL AND r.source = 'person' AND r.terms >= ${AGREED} AND r.personal = 0 AND r.secret != '' ORDER BY r.at LIMIT ${AT_ONCE * 3}`)
  for (let i = 0; i < fresh.length; i += AT_ONCE) {
    const some = fresh.slice(i, i + AT_ONCE), own = some.map(r => close(JSON.parse(r.log))), ok = await known(some.map((r, k) => own[k] ? '' : r.secret), get)
    for (const [k, r] of some.entries()) {
      if (ok[k] === null) continue // asked again tomorrow
      const x = ok[k] ? await row(r) : null
      sql.exec('INSERT OR REPLACE INTO shared VALUES (?, ?, ?, NULL)', r.id, r.at, x && x.log.length >= LEAST && !check(x).length ? 'ready' : 'held')
    }
  }
  const ready = all("SELECT id, at FROM shared WHERE state = 'ready' ORDER BY at")
  if (ready.length >= ENOUGH || (ready.length && now - ready[0].at > WAIT)) sql.exec("UPDATE shared SET state = 'sending', batch = ? WHERE state = 'ready'", `${new Date(now).toISOString().slice(0, 7)}-${crypto.randomUUID().slice(0, 8)}`)
  let sent = 0
  for (const { batch } of all("SELECT DISTINCT batch FROM shared WHERE state = 'sending'")) {
    const rows = (await Promise.all(all("SELECT r.* FROM rounds r JOIN shared s ON s.id = r.id WHERE s.batch = ? AND s.state = 'sending'", batch).map(row))).filter(Boolean).sort((a, b) => a.id < b.id ? -1 : 1) // by id: the order says nothing about time
    if (rows.length) {
      const r = await get(`${base}/datasets/${repo}/resolve/main/README.md`, { headers: NICE, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('the dataset page answered ' + r.status)
      const card = withPeople(await r.text())
      await upload({ get, base, repo, token, summary: `Add ${rows.length} ${rows.length === 1 ? 'round' : 'rounds'} by people`, files: [{ path: `data/people/${batch}.jsonl`, text: rows.map(x => JSON.stringify(x)).join('\n') + '\n' }, ...(card ? [{ path: 'README.md', text: card }] : [])] })
    }
    sql.exec("UPDATE shared SET state = 'sent' WHERE batch = ?", batch); sent += rows.length
  }
  return { sent }
}
