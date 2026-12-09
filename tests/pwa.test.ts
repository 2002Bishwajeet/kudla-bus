import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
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
let page: { visibilityState: DocumentVisibilityState; activeElement: unknown; fields: { value: string }[] }
let listeners: Map<string, () => void>

function stubBrowser(ua: string, { standalone = false, touch = 5 } = {}) {
  vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: touch, standalone })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  sw.update.mockClear()
  reload.mockClear()
  store = new Map()
  listeners = new Map()
  page = { visibilityState: 'visible', activeElement: null, fields: [] }
  const listen = (type: string, fn: () => void) => listeners.set(type, fn)
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  })
  vi.stubGlobal('location', { reload })
  vi.stubGlobal('addEventListener', listen)
  vi.stubGlobal('document', {
    get visibilityState() {
      return page.visibilityState
    },
    get activeElement() {
      return page.activeElement
    },
    querySelectorAll: () => page.fields,
    addEventListener: listen,
  })
})
afterEach(() => vi.useRealTimers())

const load = () => import('../src/pwa')
const trip: ActiveTrip = { option: { legs: [], changes: 0, walkMetres: 0, scoreMin: 0 }, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 }
const startTrip = async () => (await import('../src/trip')).saveTrip(trip)
const endTrip = async () => (await import('../src/trip')).endTrip()
const fire = (type: string) => listeners.get(type)!()
const show = (state: DocumentVisibilityState) => {
  page.visibilityState = state
  fire('visibilitychange')
}
const focusField = (value: string) => {
  const field = { value }
  page.fields = [field]
  page.activeElement = field
}

describe('when a new version may reload the page', () => {
  const moment = { trip: false, hidden: false, fresh: false, typing: false }

  it('never during a trip', async () => {
    const { safeToReload } = await load()
    expect(safeToReload({ ...moment, trip: true, hidden: true })).toBe(false)
    expect(safeToReload({ ...moment, trip: true, fresh: true })).toBe(false)
  })

  it('right after opening, unless the rider is typing', async () => {
    const { safeToReload } = await load()
    expect(safeToReload({ ...moment, fresh: true })).toBe(true)
    expect(safeToReload({ ...moment, fresh: true, typing: true })).toBe(false)
  })

  it('not while the app is in use, but once it is hidden', async () => {
    const { safeToReload } = await load()
    expect(safeToReload(moment)).toBe(false)
    expect(safeToReload({ ...moment, hidden: true })).toBe(true)
    expect(safeToReload({ ...moment, hidden: true, typing: true })).toBe(true)
  })
})

describe('updates', () => {
  it('applies a new version straight away when the app was just opened, without a snackbar', async () => {
    const { startPwa } = await load()
    const onUpdate = vi.fn()
    startPwa(onUpdate)
    sw.options.onNeedRefresh!()
    expect(sw.update).toHaveBeenCalledOnce()
    expect(onUpdate).not.toHaveBeenCalled()
    sw.options.onNeedReload!()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('waits until the page is hidden once the rider has touched it', async () => {
    const { startPwa } = await load()
    startPwa(() => {})
    fire('pointerdown')
    sw.options.onNeedRefresh!()
    expect(sw.update).not.toHaveBeenCalled()
    show('hidden')
    expect(sw.update).toHaveBeenCalledOnce()
    sw.options.onNeedReload!()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('waits until the page is hidden after the first 3 s', async () => {
    const { startPwa } = await load()
    startPwa(() => {})
    vi.advanceTimersByTime(3000)
    sw.options.onNeedRefresh!()
    expect(sw.update).not.toHaveBeenCalled()
    show('hidden')
    expect(sw.update).toHaveBeenCalledOnce()
  })

  it('treats coming back to the foreground as opening the app', async () => {
    const { startPwa } = await load()
    startPwa(() => {})
    fire('keydown')
    show('hidden')
    show('visible')
    sw.options.onNeedRefresh!()
    expect(sw.update).toHaveBeenCalledOnce()
  })

  it('keeps what the rider typed until the page is hidden', async () => {
    const { startPwa } = await load()
    startPwa(() => {})
    focusField('kanka')
    sw.options.onNeedRefresh!()
    expect(sw.update).not.toHaveBeenCalled()
    // Another tab activated the new version: still wait.
    sw.options.onNeedReload!()
    expect(reload).not.toHaveBeenCalled()
    show('hidden')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('waits while a text field has focus, even when empty', async () => {
    const { startPwa } = await load()
    startPwa(() => {})
    focusField('')
    sw.options.onNeedRefresh!()
    expect(sw.update).not.toHaveBeenCalled()
  })

  it('shows the snackbar during a trip and applies once the trip ends and the page is hidden', async () => {
    const { startPwa } = await load()
    const onUpdate = vi.fn()
    await startTrip()
    startPwa(onUpdate)
    sw.options.onNeedRefresh!()
    expect(onUpdate).toHaveBeenCalledOnce()
    show('hidden')
    expect(sw.update).not.toHaveBeenCalled()

    show('visible')
    await endTrip()
    show('hidden')
    expect(sw.update).toHaveBeenCalledOnce()
  })

  it('reloads on tap when no new version is waiting yet', async () => {
    const { startPwa, applyUpdate } = await load()
    startPwa(() => {})
    applyUpdate()
    expect(reload).toHaveBeenCalledOnce()
    expect(sw.update).not.toHaveBeenCalled()
  })

  it('never reloads while a trip is active, even on tap', async () => {
    const { startPwa, applyUpdate, tripActive } = await load()
    startPwa(() => {})
    await startTrip()
    expect(tripActive()).toBe(true)
    sw.options.onNeedRefresh!()

    applyUpdate()
    expect(sw.update).not.toHaveBeenCalled()
    // Another tab activated the new version mid-trip: stay put, hidden or not.
    sw.options.onNeedReload!()
    show('hidden')
    expect(reload).not.toHaveBeenCalled()

    // After the trip, the tap reloads straight away (the new version already controls the page).
    await endTrip()
    applyUpdate()
    expect(reload).toHaveBeenCalledOnce()
    expect(sw.update).not.toHaveBeenCalled()
  })

  it('checks for a new version on open and on return to the foreground, at most every 30 min', async () => {
    const { startPwa } = await load()
    const registration = { update: vi.fn(async () => {}) }
    startPwa(() => {})
    sw.options.onRegisteredSW!('sw.js', registration as unknown as ServiceWorkerRegistration)
    expect(registration.update).toHaveBeenCalledOnce()

    show('hidden')
    show('visible')
    expect(registration.update).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(30 * 60 * 1000)
    show('hidden')
    show('visible')
    expect(registration.update).toHaveBeenCalledTimes(2)
  })
})

describe('Check for updates', () => {
  const register = async (registration: { update: () => Promise<void>; installing?: object | null }) => {
    const pwa = await load()
    pwa.startPwa(() => {})
    sw.options.onRegisteredSW!('sw.js', registration as unknown as ServiceWorkerRegistration)
    return pwa
  }

  it('checks now, ignoring the 30-minute limit, and finds nothing new', async () => {
    const registration = { update: vi.fn(async () => {}), installing: null }
    const { checkNow } = await register(registration)
    fire('pointerdown')
    expect(await checkNow()).toBe('current')
    expect(registration.update).toHaveBeenCalledTimes(2)
    expect(sw.update).not.toHaveBeenCalled()
  })

  it('reports offline, and checks again once back online', async () => {
    const registration = { update: vi.fn(async () => {}) }
    const { checkNow } = await register(registration)
    registration.update.mockRejectedValueOnce(new TypeError('offline'))
    expect(await checkNow()).toBe('offline')
    fire('online')
    expect(registration.update).toHaveBeenCalledTimes(3)
  })

  it('applies a new version straight away, even while the app is in use', async () => {
    const registration = { update: vi.fn(async () => {}), installing: {} }
    const { checkNow } = await register(registration)
    fire('pointerdown')
    focusField('')
    expect(await checkNow()).toBe('updating')
    sw.options.onNeedRefresh!()
    expect(sw.update).toHaveBeenCalledOnce()
    sw.options.onNeedReload!()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('applies a version that is already waiting', async () => {
    const registration = { update: vi.fn(async () => {}), installing: null }
    const { checkNow } = await register(registration)
    fire('pointerdown')
    sw.options.onNeedRefresh!()
    expect(sw.update).not.toHaveBeenCalled()
    expect(await checkNow()).toBe('updating')
    expect(sw.update).toHaveBeenCalledOnce()
  })

  it('never claims the latest version before the service worker has registered', async () => {
    const { startPwa, checkNow } = await load()
    startPwa(() => {})
    expect(await checkNow()).toBe('offline')
  })

  it('waits for the end of a trip', async () => {
    const registration = { update: vi.fn(async () => {}), installing: {} }
    const { checkNow } = await register(registration)
    await startTrip()
    expect(await checkNow()).toBe('updating')
    sw.options.onNeedRefresh!()
    sw.options.onNeedReload!()
    expect(sw.update).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('the "Updated to" note', () => {
  it('shows once per new version, and not on the first install', async () => {
    const { isNewVersion } = await load()
    expect(isNewVersion('1.0.0')).toBe(false)
    expect(isNewVersion('1.0.0')).toBe(false)
    expect(isNewVersion('1.1.0')).toBe(true)
    expect(isNewVersion('1.1.0')).toBe(false)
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
