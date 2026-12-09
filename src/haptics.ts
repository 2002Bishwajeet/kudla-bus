export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A short buzz on Android; iOS Safari has no `navigator.vibrate`. Off under reduced motion. */
export function haptic(pattern: number | number[] = 10): void {
  if (!reducedMotion()) navigator.vibrate?.(pattern)
}
