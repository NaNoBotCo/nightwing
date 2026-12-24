// Rounds as files. The shape itself is in src/format.mjs, which the game uses too.
import { createHash } from 'node:crypto'
import { FORMAT, MISSED, turn, check, toRow as row } from '../src/format.mjs'
export { FORMAT, MISSED, check }
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 16)
export const toRow = (r, o) => row(r, { ...o, id: hash(r.id) })

// A round from bench/selfplay.mjs → a row, or null when nothing was played.
export function fromBench(r, run, month) {
  if (!r.log?.length || r.error) return null
  const log = r.solved ? [...r.log, { guess: r.guess, hit: true }] : r.log, rows = log.map(turn)
  return { format: FORMAT, id: hash(JSON.stringify([run, r.secret, rows])), source: 'machine', run, month, result: r.solved ? 'solved' : 'stopped', secret: r.secret, turns: rows.length, solved_at: r.solved || null, cut: false, log: rows }
}

// A row → the shape src/lessons.mjs learns from.
export const toRound = row => ({ id: row.id, how: row.result, secret: row.secret || '', personal: 0, log: row.log.map(t => t.kind === 'question'
  ? { q: t.text, options: t.options, a: t.answer, ...(t.missed ? { wrong: true } : {}) }
  : { guess: t.text, ...(t.verdict === 'exact' ? { hit: true } : t.verdict === 'close' ? { close: true } : {}) }) })

export const read = s => s.split('\n').filter(Boolean).map((l, i) => { try { return JSON.parse(l) } catch { throw new Error(`line ${i + 1} is not JSON`) } })
export const lines = rows => rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '')
const cell = v => { v = v === null ? '' : Array.isArray(v) ? v.join(' | ') : String(v); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v } // a leading = or + would run as a formula in a spreadsheet
export const table = rows => ['round,source,run,secret,result,n,kind,text,options,answer,missed,verdict', ...rows.flatMap(r => r.log.map(t => [r.id, r.source, r.run, r.secret, r.result, t.n, t.kind, t.text, t.options, t.answer, t.missed, t.verdict].map(cell).join(',')))].join('\n') + '\n'
