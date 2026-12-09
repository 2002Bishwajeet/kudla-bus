import type { Operator } from './types'

export type RecentKind = 'stop' | 'place' | 'route'
export interface Recent {
  kind: RecentKind
  id: string
  label: string
}
export interface Pinned {
  name: string
  kind: RecentKind
  id: string
  lat: number
  lon: number
}

const RECENTS = 'mb:v1:recents'
const PINNED = 'mb:v1:pinned'
const BUS_FILTER = 'mb:v1:operator'
const MAX_RECENTS = 10
const MAX_PINNED = 5

export function read<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key)
    return s === null ? fallback : (JSON.parse(s) as T)
  } catch {
    return fallback
  }
}

export function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* blocked or full */
  }
}

const list = <T>(key: string): T[] => {
  const v = read<unknown>(key, [])
  return Array.isArray(v) ? (v as T[]) : []
}

export const recents = {
  get: (): Recent[] => list<Recent>(RECENTS),
  add(item: Recent): void {
    const rest = recents.get().filter((r) => !(r.kind === item.kind && r.id === item.id))
    write(RECENTS, [item, ...rest].slice(0, MAX_RECENTS))
  },
  remove(kind: RecentKind, id: string): void {
    write(RECENTS, recents.get().filter((r) => !(r.kind === kind && r.id === id)))
  },
  clear(): void {
    write(RECENTS, [])
  },
}

const samePlace = (a: Pinned, b: Pinned) => a.kind === b.kind && a.name === b.name && a.lat === b.lat && a.lon === b.lon

export const pinned = {
  get: (): Pinned[] => list<Pinned>(PINNED),
  /** Replaces a pin with the same kind and id; returns false if full. */
  add(p: Pinned): boolean {
    const rest = pinned.get().filter((x) => !(x.kind === p.kind && x.id === p.id))
    if (rest.length >= MAX_PINNED) return false
    write(PINNED, [...rest, p])
    return true
  },
  /** Removes `p`, matched on everything but its id, so a pin shown under its current id still finds the stored one. */
  remove(p: Pinned): void {
    write(PINNED, pinned.get().filter((x) => !samePlace(x, p)))
  },
  /** Unpins the pin with p's kind and id among `shown` (pins under their current ids), else pins p; false when the pins are full. */
  toggle(p: Pinned, shown: Pinned[] = pinned.get()): boolean {
    const pin = shown.find((x) => x.kind === p.kind && x.id === p.id)
    if (!pin) return pinned.add(p)
    pinned.remove(pin)
    return true
  },
  clear(): void {
    write(PINNED, [])
  },
}

export type BusFilter = 'all' | Operator

export const busFilter = {
  get(): BusFilter {
    const v = read<unknown>(BUS_FILTER, 'all')
    return v === 'private' || v === 'ksrtc' ? v : 'all'
  },
  set: (v: BusFilter): void => write(BUS_FILTER, v),
  shows: (filter: BusFilter, operator: Operator): boolean => filter === 'all' || filter === operator,
}
