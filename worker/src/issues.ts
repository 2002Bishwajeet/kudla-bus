import { NO_LONGER_RUNS } from '../../src/no-longer-runs'
import { medianPoint } from '../../src/routing/geo'

const API = 'https://api.github.com/repos/'
const APP_URL = 'https://mangalorebus.in/'
const LABEL = 'rider-report'
const DATA_LABEL = 'data'
const DIGEST_TITLE = 'Rider stop marks'
const MAX_BODY_CHARS = 65_000
const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?\d(?:[\s-]?\d){9,}/g

export interface GitHubEnv {
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string
}

export interface ProblemRow {
  id: number
  createdAt: string
  appVersion: string
  stopId: string | null
  route: string | null
  toward: string | null
  text: string | null
}

export interface MarkRow {
  id: number
  stopId: string | null
  text: string | null
  lat: number
  lon: number
  rider: string | null
  source: 'gps' | 'map'
}

interface NetworkStop {
  id: string
  name: { en: string }
  lat?: number
  lon?: number
}

export interface Names {
  stops: Map<string, NetworkStop>
  routes: Map<string, string>
}

interface Issue {
  title: string
  body: string
}

/** Markdown for the digest and the ids of the reports it covers. */
export interface Digest {
  text: string
  ids: number[]
}

export const NO_NAMES: Names = { stops: new Map(), routes: new Map() }

export async function names(): Promise<Names> {
  try {
    const net = (await (await fetch(`${APP_URL}data/network.json`)).json()) as { stops: NetworkStop[]; routes: { id: string; number: string }[] }
    return { stops: new Map(net.stops.map((s) => [s.id, s])), routes: new Map(net.routes.map((r) => [r.id, r.number])) }
  } catch {
    return NO_NAMES
  }
}

const scrub = (s: string) => s.replace(CONTACT, '[removed]')
const code = (s: string) => `\`${s.replace(/[`|\r\n]/g, ' ')}\``
const position = (lat: number, lon: number) => `${lat}, ${lon}`
const sources = (marks: MarkRow[]) =>
  (['gps', 'map'] as const)
    .flatMap((s) => {
      const n = marks.filter((m) => m.source === s).length
      return n ? [`${n} ${s}`] : []
    })
    .join(', ')

function fenced(text: string): string {
  const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length + 1)))
  return `${fence}\n${text}\n${fence}`
}

function stopLabel(id: string, { stops }: Names): string {
  const stop = stops.get(id)
  return stop ? `${stop.name.en} (\`${stop.id}\`)` : code(scrub(id))
}

function stopLine(id: string, net: Names): string {
  const stop = net.stops.get(id)
  const at = stop?.lat != null && stop.lon != null ? ` at ${position(stop.lat, stop.lon)}` : ''
  const link = stop ? `, [open in the app](${APP_URL}#/nearby?stop=${encodeURIComponent(id)})` : ''
  return `**Stop:** ${stopLabel(id, net)}${at}${link}`
}

export function problemIssue(row: ProblemRow, net: Names): Issue {
  const text = row.text ? scrub(row.text) : ''
  const stop = row.stopId ? net.stops.get(row.stopId) : undefined
  const route = row.route ? (net.routes.get(row.route) ?? scrub(row.route)) : undefined
  const toward = row.toward ? (net.stops.get(row.toward)?.name.en ?? scrub(row.toward)) : undefined
  const removed = [row.text, row.stopId, row.route, row.toward, row.appVersion].some((s) => s && scrub(s) !== s)
  return {
    title: `Rider report: ${[stop?.name.en ?? route, text.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim().slice(0, 60)].filter(Boolean).join(' — ')}`,
    body: [
      row.stopId && stopLine(row.stopId, net),
      (route || toward) && `**Route:** ${[route && code(route), toward && `toward ${code(toward)}`].filter(Boolean).join(', ')}`,
      `**App version:** ${code(scrub(row.appVersion))}`,
      `**Date:** ${row.createdAt.slice(0, 10)}`,
      `**Report:** ${row.id}`,
      text && `\n${fenced(text)}`,
      removed && '\n_Contact details removed._',
    ]
      .filter(Boolean)
      .join('\n'),
  }
}

function markRows(marks: MarkRow[], net: Names): Digest[] {
  const byStop = new Map<string, MarkRow[]>()
  for (const m of marks) {
    const key = m.stopId ? stopLabel(m.stopId, net) : code(scrub(m.text ?? ''))
    byStop.set(key, [...(byStop.get(key) ?? []), m])
  }
  return Array.from(byStop, ([stop, ms]) => {
    const { lat, lon } = medianPoint(ms)
    return { text: `| ${stop} | ${ms.length} | ${new Set(ms.map((m) => m.rider)).size} | ${position(lat, lon)} | ${sources(ms)} |`, ids: ms.map((m) => m.id) }
  })
}

/** `head` and as many whole `parts` as fit in `room` characters, in order. */
function pack(head: string, sep: string, parts: Digest[], room: number): Digest {
  let text = head
  const ids: number[] = []
  for (const part of parts) {
    if (text.length + sep.length + part.text.length > room) break
    text += sep + part.text
    ids.push(...part.ids)
  }
  return { text: ids.length ? text : '', ids }
}

export function digest(marks: MarkRow[], problems: ProblemRow[], net: Names): Digest {
  const head = '## New stop marks\n\nRun `npm run data:crowd` to apply them.\n\n| Stop | Marks | Riders | Median position | Source |\n| --- | ---: | ---: | --- | --- |'
  const table = pack(head, '\n', markRows(marks, net), MAX_BODY_CHARS)
  const reports = problems.map((p) => ({ text: `### Report ${p.id}\n\n${problemIssue(p, net).body}`, ids: [p.id] }))
  const past = pack('## Problem reports past the daily limit', '\n\n', reports, MAX_BODY_CHARS - table.text.length - 2)
  return { text: [table.text, past.text].filter(Boolean).join('\n\n'), ids: [...table.ids, ...past.ids] }
}

async function send(env: GitHubEnv, method: 'POST' | 'PATCH', path: string, body: unknown): Promise<Response | undefined> {
  try {
    return await fetch(`${API}${env.GITHUB_REPO}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'mangalore-bus-reports',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(body),
    })
  } catch {
    return undefined
  }
}

export async function createIssue(env: GitHubEnv, issue: Issue, labels = [LABEL]): Promise<number | undefined> {
  await send(env, 'POST', '/labels', { name: LABEL, color: 'fbca04', description: 'Sent by a rider through the report worker' })
  const res = await send(env, 'POST', '/issues', { ...issue, labels })
  return res?.ok ? ((await res.json()) as { number: number }).number : undefined
}

/** Reopens `known`, changing `fields` with it: whether GitHub did, or undefined when there is no such issue. */
async function reopen(env: GitHubEnv, known: number | undefined, fields = {}): Promise<boolean | undefined> {
  if (!known) return undefined
  const res = await send(env, 'PATCH', `/issues/${known}`, { state: 'open', ...fields })
  return res?.status === 404 || res?.status === 410 ? undefined : !!res?.ok
}

const comment = async (env: GitHubEnv, issue: number, body: string) => (await send(env, 'POST', `/issues/${issue}/comments`, { body }))?.ok

export async function postDigest(env: GitHubEnv, known: number | undefined, body: string): Promise<number | undefined> {
  const reopened = await reopen(env, known)
  if (reopened === undefined) return createIssue(env, { title: DIGEST_TITLE, body })
  return reopened && (await comment(env, known!, body)) ? known : undefined
}

export type NoLongerRunsRow = ProblemRow & { route: string; text: string }

export const isNoLongerRuns = (row: ProblemRow): row is NoLongerRunsRow => !!row.route && !!row.text?.startsWith(NO_LONGER_RUNS)

function noLongerRunsIssue(routeId: string, number: string, riders: number, date: string, issue?: number): Issue {
  const correction = { type: 'discontinue', routeId, source: `#${issue}`, date }
  return {
    title: `Route ${number} reported as no longer running`,
    body: [
      `Riders say route ${code(number)} no longer runs. Each report is a comment below.`,
      `**Riders who reported it:** ${riders}`,
      issue && `Once it is confirmed, add this to \`data/manual/corrections.json\`:\n\n${fenced(JSON.stringify(correction))}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

/**
 * Adds a report that a route no longer runs to the route's issue, `known`, as a comment, as the digest does,
 * or opens that issue. The issue's body keeps the rider count and the correction, which names the issue, up to date.
 */
export async function postNoLongerRuns(env: GitHubEnv, known: number | undefined, row: NoLongerRunsRow, riders: number, net: Names): Promise<number | undefined> {
  const routeId = scrub(row.route)
  const number = net.routes.get(row.route) ?? routeId
  const date = row.createdAt.slice(0, 10)
  const report = problemIssue({ ...row, text: row.text.slice(NO_LONGER_RUNS.length).trim() || null }, net).body
  const reopened = await reopen(env, known, { body: noLongerRunsIssue(routeId, number, riders, date, known).body })
  if (reopened === false) return undefined
  const issue = reopened ? known : await createIssue(env, noLongerRunsIssue(routeId, number, riders, date), [LABEL, DATA_LABEL])
  if (!issue) return undefined
  if (!reopened) await send(env, 'PATCH', `/issues/${issue}`, { body: noLongerRunsIssue(routeId, number, riders, date, issue).body })
  return (await comment(env, issue, report)) ? issue : undefined
}
