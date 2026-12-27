// Durable ABL heartbeat. Only timestamps and counters leave this module.
// An interrupted or failed review must not silence the learning loop.
export const REVIEW_KEY = 'abl:review'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
export async function ensureReview({ storage, hasWork, now = Date.now(), delay = MINUTE }) {
  const alarm = await storage.getAlarm()
  // Leave a due/in-flight alarm alone; recover one that has been overdue for an hour.
  if (alarm !== null && alarm >= now - HOUR) return false
  if (!await hasWork()) return false
  await storage.setAlarm(now + Math.max(MINUTE, delay))
  return true
}

export async function reviewCycle({ storage, hasWork, work, interval = 24 * HOUR, now = Date.now }) {
  const old = await storage.get(REVIEW_KEY) || { runs: 0, accepted: 0, rejected: 0, failures: 0 }
  const startedAt = now()
  const running = { ...old, startedAt, status: 'running', runs: old.runs + 1 }
  await storage.put(REVIEW_KEY, running)
  try {
    // Rearm BEFORE doing fallible work; the independent watchdog also checks for a lost alarm.
    if (await hasWork()) await storage.setAlarm(startedAt + Math.max(MINUTE, interval))
    const result = await work()
    const state = {
      ...running, finishedAt: now(), lastSuccessAt: now(), status: result,
      accepted: old.accepted + +(result === 'accepted'), rejected: old.rejected + +(result === 'rejected'),
      lastChangeAt: result === 'accepted' ? now() : old.lastChangeAt ?? null,
    }
    await storage.put(REVIEW_KEY, state)
    return state
  } catch {
    const state = { ...running, finishedAt: now(), status: 'failed', failures: old.failures + 1 }
    await storage.put(REVIEW_KEY, state)
    return state
  }
}
