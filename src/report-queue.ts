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

/** sent: the worker has it. offline: no answer, it waits on the phone. failed: the worker turned it down. */
export type Outcome = 'sent' | 'offline' | 'failed'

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

async function deliver(url: string, post: Post, report: WorkerReport): Promise<Outcome | 'rejected'> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const body = JSON.stringify(report)
    const res = await post(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal })
    return res.ok ? 'sent' : res.status === 400 ? 'rejected' : 'failed'
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

const shown = (outcome: Outcome | 'rejected'): Outcome => (outcome === 'rejected' ? 'failed' : outcome)

async function drain(url: string, post: Post, now: number): Promise<Map<string, Outcome>> {
  write(QUEUE, pending().filter((q) => now - q.at < MAX_AGE_MS))
  const outcomes = new Map<string, Outcome>()
  const next = () => pending().find((q) => !outcomes.has(q.id))
  for (let q = next(); q; q = next()) {
    const outcome = await deliver(url, post, q.report)
    if (outcome === 'offline') break
    outcomes.set(q.id, shown(outcome))
    const failures = q.failures + 1
    replace(q.id, outcome === 'failed' && failures < MAX_FAILURES ? { ...q, failures } : undefined)
  }
  return outcomes
}

let draining: Promise<Map<string, Outcome>> | undefined

/** Sends what waits on the phone, oldest first, one pass at a time; resolves to what became of each report tried. */
export function flush(url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<Map<string, Outcome>> {
  if (!url) return Promise.resolve(new Map())
  return (draining ??= drain(url, post, now).finally(() => (draining = undefined)))
}

/** Keeps the report until the worker has it, and says whether it went now, waits for the network, or was turned down. */
export async function sendReport(report: WorkerReport, url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<Outcome> {
  if (report.kind === 'stop-mark') write(MARK_NOTE_SEEN, true)
  const id = randomId()
  write(QUEUE, [...pending(), { id, at: now, failures: 0, report }])
  if (!url) return 'offline'
  if (!pending().some((q) => q.id === id)) return shown(await deliver(url, post, report))
  const earlier = await draining
  return earlier?.get(id) ?? (await flush(url, post, now)).get(id) ?? 'offline'
}

export function startReportQueue(url = REPORTS_URL, post: Post = fetch): () => void {
  const retry = () => void flush(url, post)
  retry()
  addEventListener('online', retry)
  return () => removeEventListener('online', retry)
}
