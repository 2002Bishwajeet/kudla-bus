import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { RegisterSWOptions } from 'vite-plugin-pwa/types'
import type { ActiveTrip } from '../src/trip'

const sw = vi.hoisted(() => ({ options: {} as RegisterSWOptions, update: vi.fn(async () => {}) }))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: RegisterSWOptions) => {
    sw.options = o
    return sw.update
  },
}))

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36'

let store: Map<string, string>
const reload = vi.fn()

function stubBrowser(ua: string, { standalone = false, touch = 5 } = {}) {
  vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: touch, standalone })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
}

beforeEach(() => {
  vi.resetModules()
  sw.update.mockClear()
  reload.mockClear()
  store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  })
  vi.stubGlobal('location', { reload })
})

const load = () => import('../src/pwa')
const trip: ActiveTrip = { option: { legs: [], changes: 0, walkMetres: 0, scoreMin: 0 }, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 }
const startTrip = async () => (await import('../src/trip')).saveTrip(trip)
const endTrip = async () => (await import('../src/trip')).endTrip()

describe('update prompt', () => {
  it('shows the prompt and activates the new version on tap', async () => {
    const { startPwa, applyUpdate } = await load()
    const onUpdate = vi.fn()
    startPwa(onUpdate)
    sw.options.onNeedRefresh!()
    expect(onUpdate).toHaveBeenCalledOnce()
    expect(sw.update).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()

    applyUpdate()
    expect(sw.update).toHaveBeenCalledOnce()
    sw.options.onNeedReload!()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads on tap when no new version is waiting yet', async () => {
    const { startPwa, applyUpdate } = await load()
    startPwa(() => {})
    applyUpdate()
    expect(reload).toHaveBeenCalledOnce()
    expect(sw.update).not.toHaveBeenCalled()
  })

  it('never reloads while a trip is active', async () => {
    const { startPwa, applyUpdate, tripActive } = await load()
    startPwa(() => {})
    await startTrip()
    expect(tripActive()).toBe(true)

    applyUpdate()
    expect(sw.update).not.toHaveBeenCalled()
    // Another tab activated the new version mid-trip: stay put.
    sw.options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()

    // After the trip, the tap reloads straight away (the new version already controls the page).
    await endTrip()
    applyUpdate()
    expect(reload).toHaveBeenCalledOnce()
    expect(sw.update).not.toHaveBeenCalled()
  })
})

describe('an active trip', () => {
  it('counts when only this page holds it, with storage blocked', async () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    const { startPwa, tripActive } = await load()
    startPwa(() => {})
    expect(tripActive()).toBe(false)
    await startTrip()
    expect(tripActive()).toBe(true)
    sw.options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()
  })

  it('counts a trip saved by an earlier page', async () => {
    store.set('mb:v1:trip', JSON.stringify(trip))
    expect((await load()).tripActive()).toBe(true)
  })
})

describe('iOS home-screen banner', () => {
  it('recognises iPhone and iPadOS, not Android or a desktop Mac', async () => {
    const { isIos } = await load()
    expect(isIos(IPHONE, 5)).toBe(true)
    expect(isIos(MAC, 5)).toBe(true)
    expect(isIos(MAC, 0)).toBe(false)
    expect(isIos(ANDROID, 5)).toBe(false)
  })

  it('shows in the iOS browser until dismissed', async () => {
    stubBrowser(IPHONE)
    const { wantsIosBanner, dismissIosBanner } = await load()
    expect(wantsIosBanner()).toBe(true)
    dismissIosBanner()
    expect(wantsIosBanner()).toBe(false)
  })

  it('stays hidden on the home screen and off iOS', async () => {
    stubBrowser(IPHONE, { standalone: true })
    expect((await load()).wantsIosBanner()).toBe(false)
    vi.resetModules()
    stubBrowser(ANDROID)
    expect((await load()).wantsIosBanner()).toBe(false)
  })
})
