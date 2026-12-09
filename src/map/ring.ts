import { ME_PX } from './style';

/** The breathing ring for the you-are-here dot, drawn as a DOM marker since CSS cannot animate a MapLibre layer; paused while the page is hidden. */
export function meRing(): { el: HTMLElement; stop(): void } {
  const el = document.createElement('div');
  el.className = 'me-ring';
  el.style.width = el.style.height = `${ME_PX}px`;
  const pause = () => el.classList.toggle('paused', document.visibilityState === 'hidden');
  pause();
  document.addEventListener('visibilitychange', pause);
  return { el, stop: () => document.removeEventListener('visibilitychange', pause) };
}
