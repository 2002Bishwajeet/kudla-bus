export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

// iOS Safari has no navigator.vibrate
export function haptic(): void {
  if (!reducedMotion()) navigator.vibrate?.(10)
}
