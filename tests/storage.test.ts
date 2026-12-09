import { describe, it, expect, beforeEach, vi } from 'vitest'
import { read, write, recents, pinned, busFilter } from '../src/storage'

const mem = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  }
}

describe('storage', () => {
  beforeEach(() => vi.stubGlobal('localStorage', mem()))

  it('never throws when storage throws', () => {
    const boom = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom })
    expect(read('x', 7)).toBe(7)
    expect(() => write('x', 1)).not.toThrow()
    expect(() => recents.add({ kind: 'stop', id: 'a', label: 'A' })).not.toThrow()
    expect(recents.get()).toEqual([])
    expect(() => recents.clear()).not.toThrow()
    expect(() => pinned.add({ name: 'Stay', kind: 'stop', id: 'a', lat: 1, lon: 2 })).not.toThrow()
    expect(pinned.get()).toEqual([])
  })
  it('falls back on corrupt JSON', () => {
    localStorage.setItem('k', '{bad')
    expect(read('k', 3)).toBe(3)
    localStorage.setItem('mb:v1:recents', '"str"')
    expect(recents.get()).toEqual([])
  })
  it('recents: newest first, dedupe by kind+id, cap 10', () => {
    for (let i = 0; i < 12; i++) recents.add({ kind: 'stop', id: String(i), label: `S${i}` })
    expect(recents.get()).toHaveLength(10)
    expect(recents.get()[0].id).toBe('11')
    recents.add({ kind: 'stop', id: '5', label: 'S5' })
    expect(recents.get()[0].id).toBe('5')
    expect(recents.get().filter((r) => r.id === '5')).toHaveLength(1)
    recents.add({ kind: 'route', id: '5', label: 'R5' })
    expect(recents.get().filter((r) => r.id === '5')).toHaveLength(2)
    recents.remove('route', '5')
    expect(recents.get().some((r) => r.kind === 'route')).toBe(false)
    recents.clear()
    expect(recents.get()).toEqual([])
  })
  it('pinned: cap 5, replaces by kind+id', () => {
    for (let i = 0; i < 5; i++)
      expect(pinned.add({ name: `P${i}`, kind: 'place', id: String(i), lat: 0, lon: 0 })).toBe(true)
    expect(pinned.add({ name: 'extra', kind: 'place', id: 'x', lat: 0, lon: 0 })).toBe(false)
    expect(pinned.add({ name: 'P0 renamed', kind: 'place', id: '0', lat: 0, lon: 0 })).toBe(true)
    expect(pinned.get()).toHaveLength(5)
    pinned.remove({ name: 'P0 renamed', kind: 'place', id: '0', lat: 0, lon: 0 })
    expect(pinned.get()).toHaveLength(4)
    pinned.clear()
    expect(pinned.get()).toEqual([])
  })
  it('pinned.toggle: pins, unpins by kind+id, false only when full', () => {
    const urwa = { name: 'Urwa Store', kind: 'stop', id: 'urwa', lat: 1, lon: 2 } as const
    expect(pinned.toggle(urwa)).toBe(true)
    expect(pinned.get()).toEqual([urwa])
    expect(pinned.toggle({ ...urwa, name: 'ಉರ್ವ ಸ್ಟೋರ್' })).toBe(true)
    expect(pinned.get()).toEqual([])
    for (let i = 0; i < 5; i++) pinned.add({ name: `P${i}`, kind: 'place', id: String(i), lat: 0, lon: 0 })
    expect(pinned.toggle(urwa)).toBe(false)
    expect(pinned.get().some((p) => p.id === 'urwa')).toBe(false)
    expect(pinned.toggle({ name: 'P3', kind: 'place', id: '3', lat: 0, lon: 0 })).toBe(true)
    expect(pinned.get()).toHaveLength(4)
  })
  it('pinned.toggle unpins a pin stored under an id that moved, found among the shown pins', () => {
    const old = { name: 'Kadri Park', kind: 'place', id: '0', lat: 1, lon: 2 } as const
    pinned.add(old)
    const shown = [{ ...old, id: 'kadri-park' }]
    expect(pinned.toggle({ ...old, id: 'kadri-park' }, shown)).toBe(true)
    expect(pinned.get()).toEqual([])
  })
  it('bus filter: defaults to all, keeps a valid choice, ignores junk', () => {
    expect(busFilter.get()).toBe('all')
    busFilter.set('ksrtc')
    expect(busFilter.get()).toBe('ksrtc')
    expect(localStorage.getItem('mb:v1:operator')).toBe('"ksrtc"')
    localStorage.setItem('mb:v1:operator', '"bullock-cart"')
    expect(busFilter.get()).toBe('all')
  })
  it('bus filter: which routes show', () => {
    expect(busFilter.shows('all', 'ksrtc')).toBe(true)
    expect(busFilter.shows('private', 'private')).toBe(true)
    expect(busFilter.shows('private', 'ksrtc')).toBe(false)
  })
})
