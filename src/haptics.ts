export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A short buzz to confirm a tap, on Android; iOS Safari has no `navigator.vibrate`. Off under reduced motion. */
export function haptic(): void {
  if (!reducedMotion()) navigator.vibrate?.(10)
}
