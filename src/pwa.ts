// Service worker and home-screen rules (docs/SPEC.md → Offline caching).
import { registerSW } from 'virtual:pwa-register'
import { read, write } from './storage'

const TRIP_KEY = 'mb:v1:trip'
const IOS_BANNER_KEY = 'mb:v1:iosBanner'
const FRESH_MS = 3000
const CHECK_EVERY_MS = 30 * 60 * 1000
const TEXT_FIELDS = 'input:not([type=radio]):not([type=checkbox]), textarea'

export const tripActive = (): boolean => read<unknown>(TRIP_KEY, null) !== null

export interface Moment {
  trip: boolean
  hidden: boolean
  /** Opened or brought to the foreground under 3 s ago, with no input since. */
  fresh: boolean
  /** A text field has focus or holds text. */
  typing: boolean
}

/** Whether a new version may reload the page now. */
export const safeToReload = ({ trip, hidden, fresh, typing }: Moment): boolean =>
  !trip && (hidden || (fresh && !typing))

let update: (() => Promise<void>) | undefined
let registration: ServiceWorkerRegistration | undefined
// Set once the new version controls the page (this tab's tap, or another tab's): only a reload is left.
let activated = false
let updateWaiting = false
let applying = false
let openedAt = 0
let touched = false
let checkedAt = -Infinity

const typing = (): boolean =>
  Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(TEXT_FIELDS)).some(
    (f) => f.value !== '' || f === document.activeElement,
  )

const currentMoment = (): Moment => ({
  trip: tripActive(),
  hidden: document.visibilityState === 'hidden',
  fresh: !touched && Date.now() - openedAt < FRESH_MS,
  typing: typing(),
})

function applyWhenSafe(): void {
  if ((updateWaiting || activated) && safeToReload(currentMoment())) applyUpdate()
}

function checkForUpdate(): void {
  if (!registration || Date.now() - checkedAt < CHECK_EVERY_MS) return
  checkedAt = Date.now()
  registration.update().catch(() => {})
}

function opened(): void {
  openedAt = Date.now()
  touched = false
}

const touch = (): void => {
  touched = true
}

/** Registers the service worker; onUpdate runs when a new version is waiting during a trip. */
export function startPwa(onUpdate: () => void): void {
  opened()
  addEventListener('pointerdown', touch, true)
  addEventListener('keydown', touch, true)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      opened()
      checkForUpdate()
    }
    applyWhenSafe()
  })
  update = registerSW({
    onRegisteredSW(_, r) {
      registration = r
      checkForUpdate()
    },
    onNeedRefresh() {
      updateWaiting = true
      if (tripActive()) onUpdate()
      else applyWhenSafe()
    },
    onNeedReload() {
      activated = true
      if (applying && !tripActive()) location.reload()
      else applyWhenSafe()
    },
  })
}

/** The snackbar action: activate the waiting version, which then reloads the page via onNeedReload. */
export function applyUpdate(): void {
  if (tripActive()) return
  if (activated || !updateWaiting) location.reload()
  else {
    applying = true
    void update?.()
  }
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
