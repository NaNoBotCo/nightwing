// The owner's download of saved rounds.  node tools/pull.mjs [--out data/people] [--full private] [--db main.sqlite]
// Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or a database already downloaded (--db).
// data/people gets what may be published. --full also writes every round, private secrets and typed words included, for the owner only.
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toRow, lines, table, check } from './format.mjs'
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }, out = arg('out', 'data/people')
const { CLOUDFLARE_ACCOUNT_ID: acct, CLOUDFLARE_API_TOKEN: tok } = process.env
const dir = mkdtempSync(join(tmpdir(), 'nightwing-')); let db = arg('db')
try {
  if (!db) {
    if (!acct || !tok) throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or give --db.')
    const api = async p => { const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/workers/durable_objects/namespaces${p}`, { headers: { Authorization: 'Bearer ' + tok } }); if (!r.ok) throw new Error(`Cloudflare answered ${r.status}: ${(await r.text()).slice(0, 200)}`); return r }
    const space = (await (await api('?per_page=1000')).json()).result.find(n => n.script === arg('worker', 'nightwing') && n.class === 'Memory')
    if (!space) throw new Error('No saved rounds here yet: the Memory class is not deployed.')
    writeFileSync(join(dir, 'a.zip'), Buffer.from(await (await api(`/${space.id}/export?durable_object_name=all&jurisdiction=none`)).arrayBuffer()), { mode: 0o600 })
    execFileSync('unzip', ['-q', join(dir, 'a.zip'), '-d', dir]); db = join(dir, 'main.sqlite')
    if (existsSync(join(dir, 'INCOMPLETE.txt'))) console.error('Cloudflare marked this download incomplete. Some late rounds may be missing.')
  }
  const base = new DatabaseSync(db, { readOnly: !!arg('db') })
  if (!base.prepare("SELECT 1 FROM sqlite_master WHERE name = 'rounds'").get()) throw new Error('The download has no rounds yet. Cloudflare exports a slightly older copy; try again later.')
  const saved = base.prepare("SELECT * FROM rounds WHERE source = 'person' ORDER BY at").all().map(r => ({ ...r, log: JSON.parse(r.log) }))
  const rows = saved.map(r => toRow(r)).filter(Boolean).sort((a, b) => a.id < b.id ? -1 : 1), bad = rows.flatMap(r => check(r)) // by id, so the order says nothing about time
  if (bad.length) throw new Error(bad.slice(0, 5).join('; '))
  if (rows.length) { mkdirSync(out, { recursive: true }); writeFileSync(out + '/rounds.jsonl', lines(rows)); writeFileSync(out + '/turns.csv', table(rows)) }
  if (arg('full')) { mkdirSync(arg('full'), { recursive: true, mode: 0o700 }); writeFileSync(arg('full') + '/rounds-full.jsonl', lines(saved.map(r => toRow(r, { full: true }))), { mode: 0o600 }) }
  const n = f => saved.filter(f).length
  console.log(`${saved.length} saved. For publishing: ${rows.length}. Staying home: ${n(r => !r.secret)} with no known secret, ${n(r => r.secret && r.personal !== 0)} private or unchecked, ${n(r => r.terms < 2)} from before the notice.`)
  if (rows.length) console.log('Read these before publishing:\n' + [...new Set(rows.map(r => r.secret))].sort().map(s => '  ' + s).join('\n'))
} catch (e) { console.error(e.message); process.exitCode = 1 } finally { rmSync(dir, { recursive: true, force: true }) }
