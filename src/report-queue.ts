import type { WorkerReport } from './report'
import { read, write } from './storage'

const QUEUE = 'mb:v1:reports'
const CLIENT_ID = 'mb:v1:clientId'
const MARK_NOTE_SEEN = 'mb:v1:markNoteSeen'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_FAILURES = 5
const TIMEOUT_MS = 15_000

/** POST /reports on the report worker; unset, reports go out as GitHub issue or email drafts instead. */
export const REPORTS_URL: string | undefined = import.meta.env.VITE_REPORTS_URL || undefined

type Post = (url: string, init: RequestInit) => Promise<Response>

/** sent: the worker has it. queued: it waits on the phone to go later. failed: it is not sent and will not be. */
export type Outcome = 'sent' | 'queued' | 'failed'

/** busy: a 5xx or 429, worth trying again. rejected: a 400, never. */
type Answer = 'sent' | 'offline' | 'busy' | 'rejected'

interface Queued {
  id: string
  at: number
  failures: number
  report: WorkerReport
}

const randomId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

export function pending(): Queued[] {
  const v = read<unknown>(QUEUE, [])
  return Array.isArray(v) ? (v as Queued[]) : []
}

const replace = (id: string, next?: Queued) => write(QUEUE, pending().flatMap((q) => (q.id !== id ? [q] : next ? [next] : [])))

/** No stop mark has gone from this phone yet: the rider has not seen what one sends. */
export const firstStopMark = (): boolean => read<unknown>(MARK_NOTE_SEEN, false) !== true

/** A random id kept on the phone, only for the worker's hourly limit. */
export function clientId(): string {
  const saved = read<unknown>(CLIENT_ID, null)
  if (typeof saved === 'string' && saved) return saved
  const id = randomId()
  write(CLIENT_ID, id)
  return id
}

async function deliver(url: string, post: Post, report: WorkerReport): Promise<Answer> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const body = JSON.stringify(report)
    const res = await post(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal })
    return res.ok ? 'sent' : res.status === 400 ? 'rejected' : 'busy'
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

async function drain(url: string, post: Post, now: number): Promise<Map<string, Outcome>> {
  write(QUEUE, pending().filter((q) => now - q.at < MAX_AGE_MS))
  const outcomes = new Map<string, Outcome>()
  const next = () => pending().find((q) => !outcomes.has(q.id))
  for (let q = next(); q; q = next()) {
    const answer = await deliver(url, post, q.report)
    if (answer === 'offline') break
    const failures = q.failures + 1
    const kept = answer === 'busy' && failures < MAX_FAILURES
    outcomes.set(q.id, answer === 'sent' ? 'sent' : kept ? 'queued' : 'failed')
    replace(q.id, kept ? { ...q, failures } : undefined)
  }
  return outcomes
}

let draining: Promise<Map<string, Outcome>> | undefined

/** Sends what waits on the phone, oldest first, one pass at a time; resolves to what became of each report tried. */
export function flush(url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<Map<string, Outcome>> {
  if (!url) return Promise.resolve(new Map())
  return (draining ??= drain(url, post, now).finally(() => (draining = undefined)))
}

/** Keeps the report until the worker has it, and says whether it went now, waits on the phone to go later, or will not go. */
export async function sendReport(report: WorkerReport, url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<Outcome> {
  if (report.kind === 'stop-mark') write(MARK_NOTE_SEEN, true)
  const id = randomId()
  write(QUEUE, [...pending(), { id, at: now, failures: 0, report }])
  if (!url) return 'queued'
  if (!pending().some((q) => q.id === id)) return (await deliver(url, post, report)) === 'sent' ? 'sent' : 'failed'
  const earlier = await draining
  return earlier?.get(id) ?? (await flush(url, post, now)).get(id) ?? 'queued'
}

export function startReportQueue(url = REPORTS_URL, post: Post = fetch): () => void {
  const retry = () => void flush(url, post)
  retry()
  addEventListener('online', retry)
  return () => removeEventListener('online', retry)
}
