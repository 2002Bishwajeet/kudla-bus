import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/map/support', () => ({ mapSupported: () => true }))

const ORIGIN = 'https://kudla.test'
const BASE = `${ORIGIN}${import.meta.env.BASE_URL}`
const LIST = [
  { path: 'assets/map-abc.js', bytes: 300, rev: 'a1' },
  { path: 'map/mangalore.pmtiles', bytes: 1000, rev: 'b1' },
  { path: 'map/glyphs/Noto Sans Regular/0-255.pbf', bytes: 200, rev: 'c1' },
]
const TOTAL = 1500

class FakeCache {
  store = new Map<string, ArrayBuffer>()
  async match(req: string | { url: string }) {
    const body = this.store.get(typeof req === 'string' ? req : req.url)
    return body && new Response(body)
  }
  async put(url: string, res: Response) {
    this.store.set(url, await res.arrayBuffer())
  }
  async keys() {
    return [...this.store.keys()].map((url) => ({ url }))
  }
  async delete(req: { url: string }) {
    return this.store.delete(req.url)
  }
}

let list: typeof LIST
let cache: FakeCache
let oldCache: FakeCache | undefined
let storage: Map<string, string>
let fetched: string[]
let failing: string | undefined

function stubBrowser(connection?: { type?: string }) {
  vi.stubGlobal('navigator', { connection, serviceWorker: { ready: Promise.resolve() } })
}

beforeEach(() => {
  vi.resetModules()
  list = LIST
  cache = new FakeCache()
  oldCache = undefined
  storage = new Map()
  fetched = []
  failing = undefined
  vi.stubGlobal('location', { href: `${BASE}#/settings` })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  })
  vi.stubGlobal('caches', {
    open: async (name: string) => (name === 'kudla-bus-map' ? (oldCache ??= new FakeCache()) : cache),
    has: async (name: string) => name !== 'kudla-bus-map' || !!oldCache,
    delete: async (name: string) => {
      if (name === 'kudla-bus-map') oldCache = undefined
      else cache = new FakeCache()
      return true
    },
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURI(url.slice(BASE.length)).split('?')[0]
    if (path === 'offline-map.json') return Response.json(list)
    fetched.push(path)
    if (path === failing) return new Response('gone', { status: 404 })
    return new Response(new Uint8Array(list.find((f) => f.path === path)!.bytes))
  })
  stubBrowser()
})

const load = () => import('../src/map/offline')
const settle = () => new Promise((r) => setTimeout(r, 0))
const url = (path: string) => new URL(path, BASE).href
const key = (f: (typeof LIST)[number]) => `${url(f.path)}?v=${f.rev}`

describe('offline map', () => {
  it('is not downloaded at first and says how much it will take', async () => {
    const { offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: TOTAL })
  })

  it('downloads every file into the cache by revision, reporting bytes against the total, then is ready', async () => {
    const { downloadOfflineMap, offlineMapStatus, watchOfflineMap } = await load()
    const progress: [number, number][] = []
    watchOfflineMap((s) => s.state === 'downloading' && progress.push([s.done, s.total]))
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'))
    await downloadOfflineMap()
    vi.useRealTimers()

    expect(progress[progress.length - 1]).toEqual([TOTAL, TOTAL])
    expect(progress.map(([done]) => done)).toEqual([...progress.map(([done]) => done)].sort((a, b) => a - b))
    expect([...cache.store.keys()].sort()).toEqual(LIST.map(key).sort())
    expect(cache.store.get(key(LIST[1]))!.byteLength).toBe(1000)
    expect(await offlineMapStatus()).toEqual({ state: 'ready', bytes: TOTAL, date: Date.parse('2026-12-08T10:00:00Z') })
  })

  it('reports downloading while a download runs, and a second caller joins the same download', async () => {
    const { downloadOfflineMap, offlineMapStatus } = await load()
    const first = downloadOfflineMap()
    const second = downloadOfflineMap()
    expect((await offlineMapStatus()).state).toBe('downloading')
    await Promise.all([first, second])
    expect(fetched).toHaveLength(LIST.length)
  })

  it('fetches only what is missing and drops cached files the build no longer lists', async () => {
    cache.store.set(key(LIST[1]), new ArrayBuffer(1000))
    cache.store.set(url('assets/map-old.js'), new ArrayBuffer(10))
    const { downloadOfflineMap, offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: 500 })

    await downloadOfflineMap()
    expect(fetched).toEqual(['assets/map-abc.js', 'map/glyphs/Noto Sans Regular/0-255.pbf'])
    expect(cache.store.has(url('assets/map-old.js'))).toBe(false)
    expect((await offlineMapStatus()).state).toBe('ready')
  })

  it('treats a file whose revision changed as not downloaded, and replaces it', async () => {
    const { downloadOfflineMap, offlineMapStatus } = await load()
    await downloadOfflineMap()
    list = LIST.map((f) => (f.path === 'map/mangalore.pmtiles' ? { ...f, rev: 'b2' } : f))
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: 1000 })

    fetched = []
    await downloadOfflineMap()
    expect(fetched).toEqual(['map/mangalore.pmtiles'])
    expect([...cache.store.keys()].sort()).toEqual(list.map(key).sort())
    expect((await offlineMapStatus()).state).toBe('ready')
  })

  it('counts a file cached without a revision (the map viewed online) as not downloaded', async () => {
    LIST.forEach((f) => cache.store.set(url(f.path), new ArrayBuffer(f.bytes)))
    const { offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: TOTAL })
  })

  it('rejects when a file fails, stays not downloaded, and can be retried', async () => {
    failing = 'map/mangalore.pmtiles'
    const { downloadOfflineMap, offlineMapStatus } = await load()
    await expect(downloadOfflineMap()).rejects.toThrow()
    expect((await offlineMapStatus()).state).toBe('none')

    failing = undefined
    await downloadOfflineMap()
    expect((await offlineMapStatus()).state).toBe('ready')
  })

  it('removes the offline map', async () => {
    const { downloadOfflineMap, offlineMapStatus, removeOfflineMap } = await load()
    await downloadOfflineMap()
    await removeOfflineMap()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: TOTAL })
  })
})

describe('moving to Mangalore Bus (#207)', () => {
  const OLD = `${ORIGIN}/kudla-bus/`
  const oldKey = (f: (typeof LIST)[number]) => `${new URL(f.path, OLD).href}?v=${f.rev}`

  it('keeps a map saved under the old cache name and path, and drops the old cache', async () => {
    oldCache = new FakeCache()
    LIST.forEach((f) => oldCache!.store.set(oldKey(f), new ArrayBuffer(f.bytes)))
    const { MAP_CACHE, offlineMapStatus } = await load()
    expect(MAP_CACHE).toBe('mangalore-bus-map')
    expect(await offlineMapStatus()).toEqual({ state: 'ready', bytes: TOTAL })
    expect([...cache.store.keys()].sort()).toEqual(LIST.map(key).sort())
    expect(oldCache).toBeUndefined()
  })

  it('moves a map the build at the old path already copied into the new cache', async () => {
    LIST.forEach((f) => cache.store.set(oldKey(f), new ArrayBuffer(f.bytes)))
    const { offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'ready', bytes: TOTAL })
    expect([...cache.store.keys()].sort()).toEqual(LIST.map(key).sort())
  })

  it('keeps the old path while the app is still served from it', async () => {
    oldCache = new FakeCache()
    LIST.forEach((f) => oldCache!.store.set(oldKey(f), new ArrayBuffer(f.bytes)))
    const { migrateMapCache } = await load()
    await migrateMapCache('/kudla-bus/')
    expect([...cache.store.keys()].sort()).toEqual(LIST.map(oldKey).sort())
    expect(oldCache).toBeUndefined()
  })

  it('does not bring back an old map the rider removes', async () => {
    oldCache = new FakeCache()
    LIST.forEach((f) => oldCache!.store.set(oldKey(f), new ArrayBuffer(f.bytes)))
    const { offlineMapStatus, removeOfflineMap } = await load()
    await removeOfflineMap()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: TOTAL })
  })
})

describe('whether the map can draw (#78)', () => {
  it('can online, and offline only once the map is downloaded', async () => {
    const { downloadOfflineMap, mapReachable, removeOfflineMap } = await load()
    vi.stubGlobal('navigator', { onLine: true })
    expect(mapReachable()).toBe(true)
    vi.stubGlobal('navigator', { onLine: false })
    expect(mapReachable()).toBe(false)
    await downloadOfflineMap()
    expect(mapReachable()).toBe(true)
    await removeOfflineMap()
    expect(mapReachable()).toBe(false)
  })
})

describe('the saved date', () => {
  const ready = async () => {
    LIST.forEach((f) => cache.store.set(key(f), new ArrayBuffer(f.bytes)))
    return (await load()).offlineMapStatus()
  }

  it.each([
    ['removed', JSON.stringify('removed')],
    ['missing', null],
    ['not a date', JSON.stringify({ at: 'x' })],
  ])('is left out when the stored value is %s', async (_, stored) => {
    if (stored !== null) storage.set('mb:v1:offlineMap', stored)
    expect(await ready()).toEqual({ state: 'ready', bytes: TOTAL })
  })

  it('is left out, never 1970, when storage is blocked', async () => {
    const boom = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom })
    const { downloadOfflineMap, offlineMapStatus } = await load()
    await downloadOfflineMap()
    expect(await offlineMapStatus()).toEqual({ state: 'ready', bytes: TOTAL })
  })
})

describe('watching the offline map', () => {
  it('reports the status now and after a download, remove or failure', async () => {
    const { downloadOfflineMap, removeOfflineMap, watchOfflineMap } = await load()
    const seen: string[] = []
    watchOfflineMap((s) => seen.push(s.state))
    await settle()
    expect(seen).toEqual(['none'])

    await downloadOfflineMap()
    await settle()
    expect(seen).toContain('downloading')
    expect(seen[seen.length - 1]).toBe('ready')

    await removeOfflineMap()
    await settle()
    expect(seen[seen.length - 1]).toBe('none')

    failing = 'map/mangalore.pmtiles'
    await downloadOfflineMap().catch(() => {})
    await settle()
    expect(seen[seen.length - 1]).toBe('none')
  })

  it('stops reporting once unsubscribed, as the Settings section does on unmount', async () => {
    const { downloadOfflineMap, watchOfflineMap } = await load()
    const listener = vi.fn()
    const unwatch = watchOfflineMap(listener)
    unwatch()
    failing = 'map/mangalore.pmtiles'
    await downloadOfflineMap().catch(() => {})
    await settle()
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('starting on its own', () => {
  it('downloads on Wi-Fi', async () => {
    stubBrowser({ type: 'wifi' })
    const { autoDownloadOfflineMap, offlineMapStatus } = await load()
    autoDownloadOfflineMap()
    await vi.waitFor(async () => expect((await offlineMapStatus()).state).toBe('ready'))
  })

  it.each([
    ['mobile data', { type: 'cellular' }],
    ['an unknown connection', {}],
    ['no Network Information API', undefined],
  ])('waits for the tap on %s', async (_, connection) => {
    stubBrowser(connection)
    const { autoDownloadOfflineMap } = await load()
    autoDownloadOfflineMap()
    await settle()
    expect(fetched).toEqual([])
  })

  it('never brings back a map the user removed', async () => {
    stubBrowser({ type: 'wifi' })
    const { autoDownloadOfflineMap, downloadOfflineMap, removeOfflineMap } = await load()
    await downloadOfflineMap()
    await removeOfflineMap()
    fetched = []
    autoDownloadOfflineMap()
    await settle()
    expect(fetched).toEqual([])
  })
})
