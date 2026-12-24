// One round: the count, the scoring, the turn order. Runs inside a Durable Object, or in memory for tests.
// Every move carries the `seq` it was made against. A stale or doubled tap returns the current view.
import { decide, alike } from './mind.mjs'
import { remembered } from './lessons.mjs'

export class Refused extends Error { constructor(code, say) { super(say); this.code = code } }

const clean = s => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
const cap = x => x ? x[0].toUpperCase() + x.slice(1) : ''
const fresh = () => ({ id: crypto.randomUUID(), seq: 1, log: [], trail: [], now: null, want: 'ask', over: null })

// The start-page text a round began under. 2 said rounds are saved and may be published, 3 says
// they are published by themselves when the secret is a common thing. The page sends the number with the first tap. A round begun without it is not saved.
export const TERMS = 3

export class Round {
  // store: {get(), put(state), clear()}   think: decide's ask()   spend: throws Refused when the day is used up
  // keep(record): saves a round. lore(): the lessons from earlier ones.
  constructor({ store, ask, spend = async () => {}, look, keep = () => {}, lore = async () => undefined }) { Object.assign(this, { store, ask, spend, look, keep, lore, flight: null, st: null }) }

  // What is saved: the questions, the replies as given, the guesses and how it ended. Not who played.
  record(how = this.st.over || 'left') {
    const s = this.st, hit = s.log.find(t => t.hit)
    return { id: s.id ??= crypto.randomUUID(), at: Date.now(), source: s.source, terms: s.terms, how, secret: hit?.guess || s.told || '', told: !hit && !!s.told, log: s.log.map(({ ms, clue, ...t }) => t) }
  }
  // A failed save is tried again when the round is cleared.
  async shelve(how) { if (this.st?.terms && this.st.log.length && !this.st.kept) this.st.kept = await this.keep(this.record(how)) !== false }

  async state() { return this.st ??= (await this.store.get()) || null }
  async save() { await this.store.put(this.st) }

  view() {
    const s = this.st
    if (!s) return { phase: 'none' }
    const base = { seq: s.seq, turns: s.log.length, undo: !s.over && s.log.length > 0 && s.log.at(-1).guess === undefined && s.now?.guess === undefined }
    if (s.over) return { ...base, phase: 'over', result: s.over, told: s.told, guess: s.over === 'solved' ? s.now.guess : undefined, trail: this.trail() }
    if (s.now?.guess !== undefined) return { ...base, phase: 'guess', guess: s.now.guess, clue: s.now.clue, deep: !!s.now.deep }
    if (s.now) return { ...base, phase: 'ask', q: s.now.q, options: s.now.options }
    return { ...base, phase: 'thinking', forced: s.want === 'guess' }
  }
  trail() {
    const s = this.st
    return s.log.map((t, i) => t.guess !== undefined ? { guess: t.guess, clue: t.clue, close: !!t.close } : { q: t.q, a: t.a, ideas: (s.trail[i] || []).slice(0, 4) })
  }

  // Fills the current turn. Callers during a pending think share it; a retry spends no answer.
  async think() {
    const s = this.st
    if (!s || s.over || s.now) return this.view()
    if (!this.flight) {
      const seq = s.seq
      this.flight = (async () => {
        await this.spend()
        const t = await decide(this.ask, s.log, { ideas: s.trail.at(-1) || [], cast: s.cast, news: s.news || [], run: s.run, plain: s.plain, look: s.look, facts: s.facts, cut: s.cut }, s.want === 'guess', { look: this.look, lore: await this.lore(), recall: remembered, today: new Date().toISOString().slice(0, 10) })
        if (this.st !== s || s.seq !== seq || s.now || s.over) return
        s.now = t.guess !== undefined ? { guess: cap(t.guess), clue: cap(t.clue), ideas: t.ideas, deep: t.deep } : { q: t.q, options: t.options, cast: t.cast, ideas: t.ideas, deep: t.deep }
        s.news = t.news || []
        s.run = t.run
        Object.assign(s, { plain: t.plain, look: t.look, facts: t.facts, cut: t.cut })
        s.now.at = Date.now()
        s.seq++
        await this.save()
      })().finally(() => { this.flight = null })
    }
    const at = s.seq
    try { await this.flight } catch (e) { if (this.st === s && s.seq === at) throw e }
    // The round moved on while this was pending (undo, start over): think about where it is now.
    return !this.st || this.st.now || this.st.over ? this.view() : this.think()
  }

  async act(move) {
    await this.state()
    if (move.do === 'start') { await this.shelve(); this.st = { ...fresh(), terms: move.terms === TERMS ? TERMS : 0, source: move.machine === true ? 'machine' : 'person' }; await this.save(); return this.think() }
    const s = this.st
    if (!s) throw new Refused(410, 'This round is gone. Start a new one.')
    if (move.do === 'look') return s.now || s.over ? this.view() : this.think()
    if (move.do === 'tell') { // after a round the moth lost, the player may say what it was
      if (s.over !== 'quit' || s.told || !clean(move.own)) return this.view()
      s.told = clean(move.own); if (s.terms) await this.keep(this.record()); await this.save()
      return this.view()
    }
    if (move.seq !== s.seq || s.over) return s.now || s.over ? this.view() : this.think()

    if (move.do === 'answer') {
      if (!s.now?.q) return this.think()
      const { q, options, ideas, cast } = s.now
      let t
      const ms = s.now.at ? Date.now() - s.now.at : undefined // how long the question was up; in this round only
      if (Number.isInteger(move.pick) && options[move.pick] !== undefined) t = { a: options[move.pick] }
      else if (move.pick === 'unsure') t = { a: 'Not sure' }
      else if (move.pick === 'several') t = { a: options.length === 2 ? 'Both' : 'Several of these' }
      else if (move.pick === 'none' || move.pick === 'wrong') t = { a: options.length === 2 ? 'Neither' : 'None of these', wrong: true } // the question missed; two in four turns bring the deep pass
      else if (clean(move.own)) t = { a: clean(move.own), own: true }
      else throw new Refused(400, 'That answer came through empty.')
      s.log.push({ q, options, ...t, ...(ms !== undefined ? { ms } : {}) }); s.trail.push(ideas || []); s.cast = cast
      Object.assign(s, { now: null, want: 'ask', seq: s.seq + 1 })
    } else if (move.do === 'guess') { // the player asks for a guess
      if (s.now?.guess !== undefined) return this.view()
      if (s.log.length < 3) throw new Refused(400, 'Three answers first.')
      Object.assign(s, { now: null, want: 'guess', seq: s.seq + 1 })
    } else if (move.do === 'verdict') {
      if (s.now?.guess === undefined) return s.now ? this.view() : this.think()
      if (move.is === 'hit') { s.log.push({ guess: s.now.guess, clue: s.now.clue, hit: true }); s.trail.push([]); Object.assign(s, { over: 'solved', seq: s.seq + 1 }) }
      else if (move.is === 'close' || move.is === 'miss') {
        s.log.push({ guess: s.now.guess, clue: s.now.clue, ...(move.is === 'close' ? { close: true } : {}) })
        s.trail.push((s.now.ideas || []).filter(n => !alike(n, s.now.guess)))
        Object.assign(s, { now: null, want: 'ask', seq: s.seq + 1 })
      } else throw new Refused(400, 'Hit, close or miss.')
    } else if (move.do === 'undo') { // replaces the last answer; the same question comes back
      if (!this.view().undo) return s.now ? this.view() : this.think()
      const t = s.log.pop(), ideas = s.trail.pop()
      Object.assign(s, { now: { q: t.q, options: t.options, ideas }, want: 'ask', seq: s.seq + 1 })
    } else if (move.do === 'quit') {
      Object.assign(s, { over: 'quit', now: null, seq: s.seq + 1 })
    } else throw new Refused(400, 'Unknown move.')
    if (s.over) await this.shelve()
    await this.save()
    return s.now || s.over ? this.view() : this.think()
  }

  async forget() { await this.state(); await this.shelve(); this.st = null; await this.store.clear() }
}
