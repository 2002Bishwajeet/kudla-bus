const API = 'https://api.github.com/repos/'
const APP_URL = 'https://2002bishwajeet.github.io/mangalore-bus/'
const LABEL = 'rider-report'
const DIGEST_TITLE = 'Rider stop marks'
const MAX_BODY_CHARS = 65_000
const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?\d(?:[\s-]?\d){9,}/g

export interface GitHubEnv {
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string
}

/** A problem report as filed: never the rider's location, accuracy, client id or rider key. */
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
  stopId: string | null
  text: string | null
  lat: number
  lon: number
  rider: string | null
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

export const NO_NAMES: Names = { stops: new Map(), routes: new Map() }

/** Stop names and positions and route numbers from the app's own network.json; none when it can't be fetched. */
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
const round5 = (x: number) => Math.round(x * 1e5) / 1e5
const position = (lat: number, lon: number) => `${round5(lat)}, ${round5(lon)}`

function fenced(text: string): string {
  const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length + 1)))
  return `${fence}\n${text}\n${fence}`
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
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
    title: `Rider report: ${[stop?.name.en ?? route, text.replace(/\s+/g, ' ').trim().slice(0, 60)].filter(Boolean).join(' — ')}`,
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

function marksTable(marks: MarkRow[], net: Names): string {
  const byStop = new Map<string, MarkRow[]>()
  for (const m of marks) {
    const key = m.stopId ? stopLabel(m.stopId, net) : code(scrub(m.text ?? ''))
    byStop.set(key, [...(byStop.get(key) ?? []), m])
  }
  const rows = Array.from(byStop, ([stop, ms]) => {
    const riders = new Set(ms.map((m) => m.rider)).size
    return `| ${stop} | ${ms.length} | ${riders} | ${position(median(ms.map((m) => m.lat)), median(ms.map((m) => m.lon)))} |`
  })
  return ['| Stop | Marks | Riders | Median position |', '| --- | ---: | ---: | --- |', ...rows].join('\n')
}

/** The day's digest: new stop marks per stop, and the problem reports past the day's issue cap. */
export function digestBody(marks: MarkRow[], problems: ProblemRow[], net: Names): string {
  return [
    marks.length && `## New stop marks\n\nRun \`npm run data:crowd\` to apply them.\n\n${marksTable(marks, net)}`,
    problems.length && `## Problem reports past the daily limit\n\n${problems.map((p) => `### Report ${p.id}\n\n${problemIssue(p, net).body}`).join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_BODY_CHARS)
}

async function post(env: GitHubEnv, path: string, body: unknown): Promise<Response | undefined> {
  try {
    return await fetch(`${API}${env.GITHUB_REPO}${path}`, {
      method: 'POST',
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

/** Opens an issue labelled rider-report, making the label first if the repo lacks it; its number, or none on failure. */
export async function createIssue(env: GitHubEnv, issue: Issue): Promise<number | undefined> {
  await post(env, '/labels', { name: LABEL, color: 'fbca04', description: 'Sent by a rider through the report worker' })
  const res = await post(env, '/issues', { ...issue, labels: [LABEL] })
  return res?.ok ? ((await res.json()) as { number: number }).number : undefined
}

/** Adds the digest to the "Rider stop marks" issue, or opens a new one when there is none or it was deleted. */
export async function postDigest(env: GitHubEnv, known: number | undefined, body: string): Promise<number | undefined> {
  if (known) {
    const res = await post(env, `/issues/${known}/comments`, { body })
    if (res?.status !== 404 && res?.status !== 410) return res?.ok ? known : undefined
  }
  return createIssue(env, { title: DIGEST_TITLE, body })
}
