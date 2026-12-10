import { directionsTo, isShortLink, MANGALURU, parseLocation } from '../../src/geocode'
import { NO_LONGER_RUNS } from '../../src/no-longer-runs'
import {
  createIssue,
  digest,
  type GitHubEnv,
  isNoLongerRuns,
  type MarkRow,
  type Names,
  names,
  NO_NAMES,
  type NoLongerRunsRow,
  postDigest,
  postNoLongerRuns,
  problemIssue,
  type ProblemRow,
} from './issues'

const APP_ORIGINS = ['https://mangalorebus.in', 'https://www.mangalorebus.in', 'http://localhost:5173']
const REPORTS_PER_CLIENT_HOUR = 30
const MAX_BODY_CHARS = 4096
const MAX_REDIRECTS = 5
const ISSUES_PER_DAY = 20
const ISSUE_TRIES = 3
const RETRIES_PER_RUN = 10

interface Statement {
  bind(...values: unknown[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}

interface Context {
  waitUntil(promise: Promise<unknown>): void
}

export interface Env extends GitHubEnv {
  DB: { prepare(sql: string): Statement }
  IP_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> }
  ADMIN_TOKEN: string
  RIDER_SALT: string
  APP_ORIGINS?: string
}

interface Report {
  kind: 'stop-mark' | 'problem'
  appVersion: string
  clientId: string
  lat?: number
  lon?: number
  accuracy?: number
  stopId?: string
  route?: string
  toward?: string
  text?: string
  source?: 'gps' | 'map'
}

type Reply = [status: number, body: unknown]

const ago = (span: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '${span}')`

const INSERT_UNDER_LIMIT = `INSERT INTO reports (kind, app_version, client_id, lat, lon, accuracy, stop_id, route, toward, text, rider, source)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12
  WHERE (SELECT COUNT(*) FROM reports WHERE client_id = ?3 AND created_at > ${ago('-1 hour')}) < ${REPORTS_PER_CLIENT_HOUR}
  RETURNING id`
const EXPORT = `SELECT id, created_at AS createdAt, kind, app_version AS appVersion, lat, lon, accuracy,
  stop_id AS stopId, route, toward, text, rider, source, status FROM reports WHERE created_at > ?1 ORDER BY id`
const PROBLEM_FIELDS = 'id, created_at AS createdAt, app_version AS appVersion, stop_id AS stopId, route, toward, text'
const CLAIM_ISSUE_SLOT = `UPDATE reports SET filed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), issue_tries = issue_tries + 1
  WHERE id = ?1 AND kind = 'problem' AND issue IS NULL AND issue_tries < ${ISSUE_TRIES}
    AND (SELECT COUNT(*) FROM reports WHERE filed_at >= date('now')) < ${ISSUES_PER_DAY}
  RETURNING ${PROBLEM_FIELDS}`
const RETRIES = `SELECT id FROM reports WHERE kind = 'problem' AND issue IS NULL AND issue_tries BETWEEN 1 AND ${ISSUE_TRIES - 1} ORDER BY id LIMIT ${RETRIES_PER_RUN}`
const UNDIGESTED = 'issue IS NULL AND issue_tries = 0'
const DIGEST = `SELECT kind, lat, lon, rider, source, ${PROBLEM_FIELDS} FROM reports WHERE ${UNDIGESTED} AND status = 'new' ORDER BY id`
const DIGEST_ISSUE = 'SELECT issue FROM reports WHERE issue IS NOT NULL AND filed_at IS NULL ORDER BY id DESC LIMIT 1'
const SAME_ROUTE_GONE = "kind = 'problem' AND route = ?1 AND instr(text, ?2) = 1"
const CLAIMED_BEFORE = `filed_at > ${ago('-5 minutes')} AND (filed_at, id) < (SELECT filed_at, id FROM reports WHERE id = ?3)`
const ROUTE_ISSUE_OR_EARLIER_CLAIM = `SELECT issue FROM reports WHERE ${SAME_ROUTE_GONE} AND filed_at IS NOT NULL AND (issue IS NOT NULL OR ${CLAIMED_BEFORE})
  ORDER BY issue IS NULL, id DESC LIMIT 1`
const FIRST_ON_ISSUE = `SELECT ${PROBLEM_FIELDS} FROM reports WHERE issue = ?1 ORDER BY filed_at, id LIMIT 1`
const ROUTE_RIDERS = `SELECT COUNT(DISTINCT rider) AS riders FROM reports WHERE ${SAME_ROUTE_GONE}`

const isText = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max
const inRange = (v: unknown, [min, max]: readonly [number, number]) => typeof v === 'number' && v >= min && v <= max
const optional = (v: unknown, valid: (v: unknown) => boolean) => v == null || valid(v)

function parseReport(body: unknown): Report | null {
  if (typeof body !== 'object' || body === null) return null
  const r = body as Record<string, unknown>
  const unlocated = r.lat == null && r.lon == null
  const valid =
    (r.kind === 'stop-mark' || r.kind === 'problem') &&
    isText(r.appVersion, 32) &&
    isText(r.clientId, 64) &&
    ((r.kind === 'problem' && unlocated) || (inRange(r.lat, MANGALURU.lat) && inRange(r.lon, MANGALURU.lon))) &&
    optional(r.accuracy, (v) => inRange(v, [0, 10_000])) &&
    [r.stopId, r.route, r.toward].every((v) => optional(v, (s) => isText(s, 100))) &&
    optional(r.text, (s) => isText(s, 1000)) &&
    optional(r.source, (s) => r.kind === 'stop-mark' && (s === 'gps' || s === 'map'))
  return valid ? (r as unknown as Report) : null
}

async function riderKey(salt: string, clientId: string): Promise<string> {
  const encode = (s: string) => new TextEncoder().encode(s)
  const key = await crypto.subtle.importKey('raw', encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encode(clientId)))
  return Array.from(mac.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function readJson(request: Request): Promise<unknown> {
  const body = await request.text()
  if (body.length > MAX_BODY_CHARS) return null
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

const filing = (env: Env) => !!env.GITHUB_TOKEN && !!env.GITHUB_REPO

type NetworkNames = () => Promise<Names>

function once(load: NetworkNames): NetworkNames {
  let loaded: Promise<Names> | undefined
  return () => (loaded ??= load())
}

async function fileNoLongerRuns(env: Env, row: NoLongerRunsRow, net: NetworkNames): Promise<number | undefined> {
  const same = [row.route, NO_LONGER_RUNS]
  const known = await env.DB.prepare(ROUTE_ISSUE_OR_EARLIER_CLAIM).bind(...same, row.id).first<{ issue: number | null }>()
  if (known && !known.issue) return undefined
  const issue = known?.issue
  const first = issue ? await env.DB.prepare(FIRST_ON_ISSUE).bind(issue).first<NoLongerRunsRow>() : null
  const { riders } = (await env.DB.prepare(ROUTE_RIDERS).bind(...same).first<{ riders: number }>())!
  return postNoLongerRuns(env, issue && first ? { issue, first } : undefined, row, riders, await net())
}

async function fileProblem(env: Env, id: number, net: NetworkNames): Promise<void> {
  const row = await env.DB.prepare(CLAIM_ISSUE_SLOT).bind(id).first<ProblemRow>()
  if (!row) return
  const issue = isNoLongerRuns(row)
    ? await fileNoLongerRuns(env, row, net)
    : await createIssue(env, problemIssue(row, row.stopId || row.route || row.toward ? await net() : NO_NAMES))
  if (issue) await env.DB.prepare('UPDATE reports SET issue = ?2 WHERE id = ?1').bind(id, issue).run()
  else await env.DB.prepare('UPDATE reports SET filed_at = NULL WHERE id = ?1').bind(id).run()
}

async function postNewReports(env: Env, net: NetworkNames): Promise<void> {
  const { results } = await env.DB.prepare(DIGEST).all<ProblemRow & MarkRow & Pick<Report, 'kind'>>()
  if (!results.length) return
  const { text, ids } = digest(results.filter((r) => r.kind === 'stop-mark'), results.filter((r) => r.kind === 'problem'), await net())
  const known = await env.DB.prepare(DIGEST_ISSUE).first<{ issue: number }>()
  const issue = await postDigest(env, known?.issue, text)
  if (issue) await env.DB.prepare(`UPDATE reports SET issue = ?1 WHERE ${UNDIGESTED} AND id IN (SELECT value FROM json_each(?2))`).bind(issue, JSON.stringify(ids)).run()
}

async function receive(request: Request, env: Env, ctx: Context): Promise<Reply> {
  if (!env.RIDER_SALT) return [503, { error: 'not configured' }]
  const { success } = await env.IP_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' })
  if (!success) return [429, { error: 'too many reports' }]
  const report = parseReport(await readJson(request))
  if (!report) return [400, { error: 'invalid report' }]
  const { kind, appVersion, clientId, lat, lon, accuracy, stopId, route, toward, text, source } = report
  const rider = await riderKey(env.RIDER_SALT, clientId)
  const row = await env.DB.prepare(INSERT_UNDER_LIMIT)
    .bind(...[kind, appVersion, clientId, lat, lon, accuracy, stopId, route, toward, text, rider, source ?? 'gps'].map((v) => v ?? null))
    .first<{ id: number }>()
  if (!row) return [429, { error: 'too many reports' }]
  if (kind === 'problem' && filing(env)) ctx.waitUntil(fileProblem(env, row.id, names))
  return [201, { id: row.id }]
}

async function exportReports(request: Request, env: Env, url: URL): Promise<Reply> {
  if (!env.ADMIN_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.ADMIN_TOKEN}`) return [401, { error: 'unauthorized' }]
  const since = Date.parse(url.searchParams.get('since') ?? '1970-01-01T00:00:00Z')
  if (Number.isNaN(since)) return [400, { error: 'since must be an ISO date' }]
  const { results } = await env.DB.prepare(EXPORT).bind(new Date(since).toISOString()).all()
  return [200, results]
}

const GOOGLE_HOST = /(^|\.)(goo\.gl|google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2}))$/
const onGoogle = (link: URL) => link.protocol === 'https:' && GOOGLE_HOST.test(link.hostname)

/**
 * Follows a pasted Google Maps short link's redirects, keeping no body, to the point in the URL it ends at,
 * or the destination's name for directions that carry no point.
 */
async function resolve(url: URL): Promise<Reply> {
  const link = url.searchParams.get('url') ?? ''
  if (!isShortLink(link)) return [400, { error: 'not a Google Maps short link' }]
  let at = new URL(link.trim())
  for (let hop = 0; hop < MAX_REDIRECTS && onGoogle(at); hop++) {
    const res = await fetch(at.href, { redirect: 'manual' })
    await res.body?.cancel()
    const next = res.headers.get('Location')
    if (!next) break
    at = new URL(next, at)
    const point = parseLocation(at.href)
    if (point) return [200, point]
    const name = directionsTo(at.href)
    if (name) return [200, { name }]
  }
  return [404, { error: 'no location in the link' }]
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin')
  const allowed = [...APP_ORIGINS, ...(env.APP_ORIGINS ?? '').split(',').map((o) => o.trim())]
  if (!origin || !allowed.includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

async function route(request: Request, env: Env, ctx: Context): Promise<Reply> {
  const url = new URL(request.url)
  if (url.pathname === '/resolve') return request.method === 'GET' ? resolve(url) : [405, { error: 'method not allowed' }]
  if (url.pathname !== '/reports') return [404, { error: 'not found' }]
  if (request.method === 'POST') return receive(request, env, ctx)
  if (request.method === 'GET') return exportReports(request, env, url)
  return [405, { error: 'method not allowed' }]
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const headers = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const [status, body] = await route(request, env, ctx)
    return Response.json(body, { status, headers })
  },

  async scheduled(_controller: unknown, env: Env): Promise<void> {
    await env.DB.prepare(`DELETE FROM reports WHERE created_at < ${ago('-180 days')}`).run()
    await env.DB.prepare(`UPDATE reports SET client_id = NULL WHERE created_at < ${ago('-1 day')}`).run()
    if (!filing(env)) return
    const { results } = await env.DB.prepare(RETRIES).all<{ id: number }>()
    const net = once(names)
    for (const { id } of results) await fileProblem(env, id, net)
    await postNewReports(env, net)
  },
}
