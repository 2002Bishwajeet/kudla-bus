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
  clear(): void {
    write(PINNED, [])
  },
}
