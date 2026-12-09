import type { WorkerReport } from './report'
import { read, write } from './storage'

const QUEUE = 'mb:v1:reports'
const CLIENT_ID = 'mb:v1:clientId'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_FAILURES = 5

/** POST /reports on the report worker; unset, reports go out as GitHub issue or email drafts instead. */
export const REPORTS_URL: string | undefined = import.meta.env.VITE_REPORTS_URL || undefined

type Post = (url: string, init: RequestInit) => Promise<Response>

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

/** No report has gone from this phone yet: the rider has not seen what one sends. */
export const firstReport = (): boolean => read<unknown>(CLIENT_ID, null) === null

/** A random id kept on the phone, only for the worker's hourly limit. */
export function clientId(): string {
  const saved = read<unknown>(CLIENT_ID, null)
  if (typeof saved === 'string' && saved) return saved
  const id = randomId()
  write(CLIENT_ID, id)
  return id
}

async function deliver(url: string, post: Post, report: WorkerReport): Promise<'sent' | 'failed' | 'offline'> {
  try {
    const res = await post(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
    return res.ok ? 'sent' : 'failed'
  } catch {
    return 'offline'
  }
}

async function drain(url: string, post: Post, now: number): Promise<void> {
  write(QUEUE, pending().filter((q) => now - q.at < MAX_AGE_MS))
  const tried = new Set<string>()
  const next = () => pending().find((q) => !tried.has(q.id))
  for (let q = next(); q; q = next()) {
    tried.add(q.id)
    const outcome = await deliver(url, post, q.report)
    if (outcome === 'offline') return
    const failures = q.failures + 1
    replace(q.id, outcome === 'failed' && failures < MAX_FAILURES ? { ...q, failures } : undefined)
  }
}

let draining: Promise<void> | undefined

/** Sends what waits on the phone, oldest first, one pass at a time. */
export function flush(url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<void> {
  if (!url) return Promise.resolve()
  return (draining ??= drain(url, post, now).finally(() => (draining = undefined)))
}

/** Keeps the report until the worker has it; true when it went now, false when it waits for the network. */
export async function sendReport(report: WorkerReport, url = REPORTS_URL, post: Post = fetch, now = Date.now()): Promise<boolean> {
  const id = randomId()
  write(QUEUE, [...pending(), { id, at: now, failures: 0, report }])
  await flush(url, post, now)
  return !pending().some((q) => q.id === id)
}

export function startReportQueue(): () => void {
  const retry = () => void flush()
  retry()
  addEventListener('online', retry)
  return () => removeEventListener('online', retry)
}
