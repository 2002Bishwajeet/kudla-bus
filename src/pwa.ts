// Service worker and home-screen rules (docs/SPEC.md → Offline caching). A new version waits in the
// background; the page reloads only when the user taps "Reload", and never while a trip is active.
import { registerSW } from 'virtual:pwa-register'
import { read, write } from './storage'

const TRIP_KEY = 'mb:v1:trip'
const IOS_BANNER_KEY = 'mb:v1:iosBanner'

export const tripActive = (): boolean => read<unknown>(TRIP_KEY, null) !== null

let update: (() => Promise<void>) | undefined
// Set once the new version controls the page (this tab's tap, or another tab's): only a reload is left.
let activated = false
// A new version is installed and waiting; without one, "Reload" has nothing to activate and just reloads.
let waiting = false

/** Registers the service worker; onUpdate runs when a new version is waiting. */
export function startPwa(onUpdate: () => void): void {
  update = registerSW({
    onNeedRefresh() {
      waiting = true
      onUpdate()
    },
    onNeedReload() {
      activated = true
      if (!tripActive()) location.reload()
    },
  })
}

/** The snackbar action: activate the waiting version, which then reloads the page via onNeedReload. */
export function applyUpdate(): void {
  if (tripActive()) return
  if (activated || !waiting) location.reload()
  else void update?.()
}

/** iPhone, iPod or iPad; iPadOS reports a Mac, so a Mac with a touch screen counts too. */
export const isIos = (ua: string, touchPoints: number): boolean =>
  /iP(hone|od|ad)/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)

/** iOS may clear site storage after a week without a visit unless the app is on the home screen. */
export function wantsIosBanner(): boolean {
  const standalone =
    (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches
  return isIos(navigator.userAgent, navigator.maxTouchPoints || 0) && !standalone && !read(IOS_BANNER_KEY, false)
}

export const dismissIosBanner = (): void => write(IOS_BANNER_KEY, true)
