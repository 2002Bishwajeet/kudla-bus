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

export const pinned = {
  get: (): Pinned[] => list<Pinned>(PINNED),
  /** Replaces a pin with the same name; returns false if full. */
  add(p: Pinned): boolean {
    const rest = pinned.get().filter((x) => x.name !== p.name)
    if (rest.length >= MAX_PINNED) return false
    write(PINNED, [...rest, p])
    return true
  },
  remove(name: string): void {
    write(PINNED, pinned.get().filter((x) => x.name !== name))
  },
  /** Unpins the pin with p's kind and id among `shown` (pins under their current ids keep their stored name), else pins p; false when the pins are full. */
  toggle(p: Pinned, shown: Pinned[] = pinned.get()): boolean {
    const pin = shown.find((x) => x.kind === p.kind && x.id === p.id)
    if (!pin) return pinned.add(p)
    pinned.remove(pin.name)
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
