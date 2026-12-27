// The screen. It sends moves and draws what comes back; the round itself lives on the server.
const $ = id => document.getElementById(id), stage = $('stage')
const esc = x => String(x ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const button = (text, action, cls = 'text') => `<button class="${cls}" data-a="${action}">${esc(text)}</button>`
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const RING = 24

let at = { phase: 'none' }, busy = false, last = null, token = 0

for (let i = 0; i < 95; i++) {
  const s = document.createElement('i')
  Object.assign(s.style, { left: Math.random() * 100 + '%', top: Math.random() * 100 + '%', opacity: Math.random() })
  $('stars').append(s)
}

function stars(n) { // 24 to a ring; past that a new ring lights inside it
  let out = ''
  for (let ring = 0; ring <= Math.min(3, Math.floor(Math.max(0, n - 1) / RING)); ring++)
    for (let i = 0; i < RING; i++) {
      const lit = i + ring * RING < n
      out += `<circle transform="rotate(${i * 15 + ring * 7.5} 200 126)" cx="200" cy="${17 + ring * 11}" r="${lit ? 3.8 : 2.3}" fill="${lit ? ['#ffe397', '#ffb95e', '#f59a7a', '#e58bb0'][ring] : '#54787e'}"/>`
    }
  $('turns').innerHTML = out
}
function view(body, kind = 'play') {
  document.body.className = kind + (at.turns >= RING ? ' deep' : '')
  stars(at.turns || 0)
  const on = at.phase === 'ask' || at.phase === 'guess'
  $('count').textContent = on ? at.turns + 1 : 'Nightwing'
  $('count').ariaLabel = on ? `Turn ${at.turns + 1}` : 'Nightwing'
  $('undo').hidden = !(at.phase === 'ask' && at.undo)
  stage.innerHTML = '<section>' + body + '</section>'
  window.scrollTo(0, 0)
  const h = stage.querySelector('h1'); if (h && kind !== '') { h.tabIndex = -1; h.focus({ preventScroll: true }) }
}
function dialog(html) { $('info').innerHTML = html; if (!$('modal').open) $('modal').showModal() }

function home() {
  token++; busy = false; at = { phase: 'none', turns: 0 }
  view('<h1>Think of a secret.</h1><p>An object, a strange memory, a thought with no name. Leave it unsaid.</p>' + button('Wake the moth', 'start', 'primary') + '<p class="note">Your answers go to an AI on Cloudflare, which may check Wikipedia. Rounds are saved for 90 days, typed words too, so the moth can learn. If the secret is a common thing, it may be guessed for someone else, and the round is published on Hugging Face for good, without typed answers.</p>', '')
}
function shut(say) {
  view(`<h1>The moth is asleep.</h1><p>${esc(say || 'Open Nightwing from its private link.')}</p>` + button('Play in a chat', 'chat'), '')
}

async function call(path, body, live = () => true) {
  let r, d
  for (const wait of [1500, 4000, 0]) { // a server that restarts, or a lost signal, gets two more tries; the same move twice counts once
    const t = Date.now(); r = undefined
    try {
      r = await fetch(path, body === undefined
        ? { signal: AbortSignal.timeout(20000) }
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) })
      d = await r.json().catch(() => ({}))
    } catch (e) { if (!wait || !(e instanceof TypeError)) throw e }
    if (r && (![502, 503, 504].includes(r.status) || Date.now() - t > 15000)) break
    if (!wait || !live()) break
    await new Promise(f => setTimeout(f, wait))
  }
  if (!r.ok) throw Object.assign(new Error(d.say || 'The thread broke. Your answers are still here.'), { closed: d.closed, gone: r.status === 410 })
  return d
}

async function move(m, tapped) { // the question stays up, with the tapped answer lit, while the moth thinks
  if (busy) return
  busy = true; last = m
  const id = ++token
  if (m.do === 'start') at = { phase: 'none', turns: 0 }
  if (!stage.querySelector('.choices') || m.do === 'look') view('<h1>One moment.</h1>')
  tapped?.classList.add('lit')
  document.body.classList.add('thinking')
  if (m.pick === 'none' && !calm) document.body.classList.add('jolt')
  $('undo').hidden = true
  $('status').textContent = 'Thinking'
  const slow = setTimeout(() => { if (id === token) stage.querySelector('h1').insertAdjacentHTML('afterend', `<p>${at.turns >= RING ? 'Rereading every answer for the trick in it.' : 'Still circling.'}</p>` + button('Stop', 'stop', 'quiet')) }, 9000)
  try {
    const next = await call('/api/round', m, () => id === token)
    if (id === token) { at = next; busy = false; draw() }
  } catch (e) {
    if (id !== token) return
    busy = false
    if (e.closed) return shut(e.message)
    if (e.gone) { home(); return dialog(`<p>${esc(e.message)}</p>`) }
    view(`<h1>A broken thread.</h1><p>${esc(e.name === 'TimeoutError' ? 'No reply in time.' : e instanceof TypeError ? 'No connection.' : e.message)}</p>` + button('Try again', 'again', 'primary') + button('Start over', 'home'))
  } finally { clearTimeout(slow); if (id === token) $('status').textContent = '' }
}

function draw() {
  if (at.phase === 'none') return home()
  if (at.phase === 'thinking') return move({ do: 'look' })
  if (at.phase === 'over') return end()
  if (at.phase === 'guess') return reveal()
  const two = at.options.length === 2
  view(`<h1${at.q.length > 45 ? ' class="long"' : ''}>${esc(at.q)}</h1><div class="choices">` + at.options.map((v, i) => button(v, 'pick' + i, 'choice')).join('') + '</div><div class="pair">' + button(two ? 'Both' : 'Several of these', 'several', 'quiet') + button(two ? 'Neither' : 'None of these', 'none', 'quiet') + '</div>' + button('Not sure', 'unsure'))
}
function reveal() {
  view(`<h1${at.guess.length > 45 ? ' class="long"' : ''}>${esc(at.guess)}?</h1><div class="choices three">` + button('Yes', 'hit', 'choice') + button('Close', 'close', 'choice') + button('No', 'miss', 'choice') + '</div>')
  if (!calm) for (const side of ['left', 'right']) $(side).animate([{ transform: 'scaleX(.1)' }, { transform: 'scaleX(1)' }], { duration: 850 })
}
function end() {
  const won = at.result === 'solved'
  view(`<small>${at.turns} ${at.turns === 1 ? 'turn' : 'turns'}</small><h1>${won ? 'Caught you.' : 'You fooled me.'}</h1>${won ? `<p>${esc(at.guess)}.</p>` : at.told ? '<p>I will remember.</p>' : ''}` + (won || at.told || !at.turns ? '' : '<form id="tell"><label for="was">What was it?</label><input id="was" maxlength="120" autocomplete="off">' + button('Tell the moth', 'tell', 'quiet') + '</form>') + button('Another secret', 'home', 'primary') + '<details><summary>The path</summary><ol>' + (at.trail || []).map(t => t.guess ? `<li>I guessed <b>${esc(t.guess)}</b>${t.close ? ' · close' : ''}${t.clue ? `<p class="note">${esc(t.clue)}</p>` : ''}</li>` : `<li>${esc(t.q)} <b>${esc(t.a)}</b>${t.ideas?.length ? `<p class="note">I had in mind · ${t.ideas.map(esc).join(' · ')}</p>` : ''}</li>`).join('') + '</ol></details>')
}

const RULES = '<h2>The wager</h2><p>Think of one secret and tap what is true of it. None of these also covers a question that makes no sense for it.</p><p>Each turn lights a star, and a guess is a turn. If I miss, we go on until I have it or you quit. After 24 I expect a trick, and I think longer.</p><p>You judge. A vague resemblance is a No; Close tells me I am near.</p><p>If I lose, you can tell me what it was. I learn from that too.</p>'
function more() {
  const on = at.phase === 'ask' || at.phase === 'guess'
  dialog('<div class="menu">' + (at.phase === 'ask' && !busy ? button('Say it in words', 'own') + (at.turns >= 3 ? button('Guess now', 'guess') : '') : '') + button('Rules', 'rules') + (on ? (busy ? '' : button('Quit', 'quit')) : button('Score', 'score') + button('Play in a chat', 'chat') + '<a href="./original/">The first build</a>') + '</div>')
}
function learningStatus(l) {
  if (!l) return '<p class="note">Learning status unavailable.</p>'
  const when = n => Number.isFinite(n) && n > 0 ? new Date(n).toLocaleString() : '—'
  const labels = { not_yet_run: 'Not reviewed yet', running: 'In review', accepted: 'New question accepted', rejected: 'Trial rejected (no improvement)', no_data: 'No saved rounds', no_eligible_branch: 'No branch has enough new evidence', budget_deferred: 'Deferred to protect game budget', trial_deferred: 'Trial incomplete; will retry', failed: 'Review failed; will retry' }
  const r = l.review || {}, overdue = Number.isFinite(l.nextReviewAt) && l.nextReviewAt < Date.now() - 3600000, status = overdue ? 'Review overdue' : labels[r.status] || 'Unknown'
  return `<h2>Learning</h2><table><tr><td>Saved rounds</td><td>${Number(l.rounds) || 0}</td></tr><tr><td>Last game saved</td><td>${when(l.lastSavedAt)}</td></tr><tr><td>Known secrets</td><td>${Number(l.secrets) || 0}</td></tr><tr><td>Questions added / avoided</td><td>${Number(l.added) || 0} / ${Number(l.dropped) || 0}</td></tr><tr><td>Pending checks</td><td>${Number(l.pending) || 0}</td></tr><tr><td>Review</td><td>${status}</td></tr><tr><td>Last completed</td><td>${when(r.finishedAt)}</td></tr><tr><td>Next review</td><td>${when(l.nextReviewAt)}</td></tr><tr><td>Accepted / rejected trials</td><td>${Number(r.accepted) || 0} / ${Number(r.rejected) || 0}</td></tr></table>`
}
async function score() {
  dialog('<h2>Score</h2><p>Counting…</p>')
  try {
    const s = await call('/api/score'), done = s.solved + s.quit, pct = n => done ? Math.round(100 * n / done) + '%' : '–'
    dialog(`<h2>Score</h2><table><tr><td>Rounds finished</td><td>${done}</td></tr><tr><td>Solved by turn 11</td><td>${pct(s.by11)}</td></tr><tr><td>Solved by turn 24</td><td>${pct(s.by24)}</td></tr><tr><td>Solved</td><td>${pct(s.solved)}</td></tr></table><p class="note">Targets: 60% by 11, 96% by 24.</p>` + learningStatus(s.learned))
  } catch (e) { dialog(`<p>${esc(e.message)}</p>`) }
}

$('more').onclick = more
document.addEventListener('submit', e => { if (e.target.id === 'tell') { e.preventDefault(); const own = $('was').value.trim(); if (own) move({ do: 'tell', seq: at.seq, own }) } })

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return
  const a = b.dataset.a, seq = at.seq
  if (a === 'shut') return $('modal').close()
  if (a === 'score') return score()
  if (a === 'rules') return dialog(RULES)
  if (a === 'home') { $('modal').close(); return home() }
  if (a === 'stop') { token++; busy = false; return view('<h1>Paused.</h1>' + button('Resume', 'again', 'primary') + button('Start over', 'home')) }
  if (busy) return
  if (a === 'again') return move(last || { do: 'look' })
  if (a === 'start') return move({ do: 'start', terms: 3 }) // the text on the start page, see TERMS in src/round.mjs
  if (a === 'chat') {
    $('modal').close()
    const { ritual } = await import('./original/ritual.mjs')
    view('<h1>Take the moth with you.</h1><p>Copy the instructions into a fresh AI chat and play there. That version stops at 25.</p>' + button('Copy instructions', 'copy', 'primary') + '<p id="copied" role="status"></p>' + button('Back', 'home') + `<details><summary>Read instructions</summary><p id="ritual">${esc(ritual)}</p></details>`)
    return
  }
  if (a === 'copy') return navigator.clipboard.writeText($('ritual').textContent).then(() => { $('copied').textContent = 'Copied. Paste into a new chat.' }, () => { $('copied').textContent = 'Open Read instructions and select the text.' })
  if (a.startsWith('pick')) return move({ do: 'answer', seq, pick: +a.slice(4) }, b)
  if (a === 'several' || a === 'none' || a === 'unsure') return move({ do: 'answer', seq, pick: a }, b)
  if (a === 'own') {
    dialog(`<h2>${esc(at.q)}</h2><form><input aria-label="Your answer" placeholder="A few words" maxlength="120" required autocomplete="off" enterkeyhint="send"><button class="primary">Send</button></form>`)
    const f = $('info').querySelector('form'), i = f.firstChild
    i.focus(); f.onsubmit = ev => { ev.preventDefault(); const own = i.value.trim(); if (own) { $('modal').close(); move({ do: 'answer', seq, own }) } }
    return
  }
  if (a === 'undo' || a === 'guess' || a === 'quit') { $('modal').close(); return move({ do: a, seq }) }
  if (a === 'hit' || a === 'close' || a === 'miss') return move({ do: 'verdict', seq, is: a }, b)
})
document.onpointermove = e => { $('iris').style.transform = `translate(${(e.clientX / innerWidth - .5) * 12}px,${(e.clientY / innerHeight - .5) * 9}px)` }

async function wake() {
  const k = new URLSearchParams(location.hash.slice(1)).get('k')
  try {
    if (k) { history.replaceState(null, '', location.pathname); await call('/api/enter', { key: k }) }
    const now = await call('/api/round')
    if (now.phase === 'none' || now.phase === 'over') return home()
    at = now; draw()
  } catch (e) {
    if (e.closed || k) return shut(e.message)
    view(`<h1>A broken thread.</h1><p>${esc(e instanceof TypeError ? 'No connection.' : e.message)}</p>` + button('Try again', 'reload', 'primary'))
    stage.querySelector('[data-a=reload]').onclick = () => location.reload()
  }
}
addEventListener('hashchange', wake)
wake()

