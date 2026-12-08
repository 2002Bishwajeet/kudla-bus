import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/map/support', () => ({ mapSupported: () => true }))

const ORIGIN = 'https://kudla.test'
const BASE = `${ORIGIN}${import.meta.env.BASE_URL}`
const LIST = [
  { path: 'assets/map-abc.js', bytes: 300 },
  { path: 'map/mangalore.pmtiles', bytes: 1000 },
  { path: 'map/glyphs/Noto Sans Regular/0-255.pbf', bytes: 200 },
]
const TOTAL = 1500

class FakeCache {
  store = new Map<string, ArrayBuffer>()
  async match(url: string) {
    const body = this.store.get(url)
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

let cache: FakeCache
let storage: Map<string, string>
let fetched: string[]
let failing: string | undefined

function stubBrowser(connection?: { type?: string }) {
  vi.stubGlobal('navigator', { connection, serviceWorker: { ready: Promise.resolve() } })
}

beforeEach(() => {
  vi.resetModules()
  cache = new FakeCache()
  storage = new Map()
  fetched = []
  failing = undefined
  vi.stubGlobal('location', { href: `${BASE}#/settings` })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  })
  vi.stubGlobal('caches', {
    open: async () => cache,
    delete: async () => {
      cache = new FakeCache()
      return true
    },
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURI(url.slice(BASE.length))
    if (path === 'offline-map.json') return Response.json(LIST)
    fetched.push(path)
    if (path === failing) return new Response('gone', { status: 404 })
    return new Response(new Uint8Array(LIST.find((f) => f.path === path)!.bytes))
  })
  stubBrowser()
})

const load = () => import('../src/map/offline')
const url = (path: string) => new URL(path, BASE).href

describe('offline map', () => {
  it('is not downloaded at first and says how much it will take', async () => {
    const { offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: TOTAL })
  })

  it('downloads every file into the cache, reporting bytes against the total, then is ready', async () => {
    const { downloadOfflineMap, offlineMapStatus } = await load()
    const progress: [number, number][] = []
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'))
    await downloadOfflineMap((done, total) => progress.push([done, total]))
    vi.useRealTimers()

    expect(progress[progress.length - 1]).toEqual([TOTAL, TOTAL])
    expect(progress.map(([done]) => done)).toEqual([...progress.map(([done]) => done)].sort((a, b) => a - b))
    expect([...cache.store.keys()].sort()).toEqual(LIST.map((f) => url(f.path)).sort())
    expect(cache.store.get(url('map/mangalore.pmtiles'))!.byteLength).toBe(1000)
    expect(await offlineMapStatus()).toEqual({ state: 'ready', bytes: TOTAL, date: Date.parse('2026-12-08T10:00:00Z') })
  })

  it('reports downloading while a download runs, and a second caller joins the same download', async () => {
    const { downloadOfflineMap, offlineMapStatus } = await load()
    const first = downloadOfflineMap(() => {})
    const joined: number[] = []
    const second = downloadOfflineMap((done) => joined.push(done))
    expect((await offlineMapStatus()).state).toBe('downloading')
    await Promise.all([first, second])
    expect(fetched).toHaveLength(LIST.length)
    expect(joined[joined.length - 1]).toBe(TOTAL)
  })

  it('fetches only what is missing and drops cached files the build no longer lists', async () => {
    cache.store.set(url('map/mangalore.pmtiles'), new ArrayBuffer(1000))
    cache.store.set(url('assets/map-old.js'), new ArrayBuffer(10))
    const { downloadOfflineMap, offlineMapStatus } = await load()
    expect(await offlineMapStatus()).toEqual({ state: 'none', bytes: 500 })

    await downloadOfflineMap(() => {})
    expect(fetched).toEqual(['assets/map-abc.js', 'map/glyphs/Noto Sans Regular/0-255.pbf'])
    expect(cache.store.has(url('assets/map-old.js'))).toBe(false)
    expect((await offlineMapStatus()).state).toBe('ready')
  })

  it('rejects when a file fails, stays not downloaded, and can be retried', async () => {
    failing = 'map/mangalore.pmtiles'
    const { downloadOfflineMap, offlineMapStatus } = await load()
    await expect(downloadOfflineMap(() => {})).rejects.toThrow()
    expect((await offlineMapStatus()).state).toBe('none')

    failing = undefined
    await downloadOfflineMap(() => {})
    expect((await offlineMapStatus()).state).toBe('ready')
  })

  it('removes the offline map', async () => {
    const { downloadOfflineMap, offlineMapStatus, removeOfflineMap } = await load()
    await downloadOfflineMap(() => {})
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
    await downloadOfflineMap(() => {})
    expect(mapReachable()).toBe(true)
    await removeOfflineMap()
    expect(mapReachable()).toBe(false)
  })
})

describe('starting on its own', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0))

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
    await downloadOfflineMap(() => {})
    await removeOfflineMap()
    fetched = []
    autoDownloadOfflineMap()
    await settle()
    expect(fetched).toEqual([])
  })
})
