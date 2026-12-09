import { render, type VNode } from 'preact';

let openHost: HTMLElement | undefined;

/**
 * Renders a modal sheet in its own root under <body>: moving or removing what opened it would otherwise
 * drop the <dialog> out of the top layer or close it mid-use. A route change closes it, as leaving the screen would.
 * One sheet at a time: a second open while one is up, such as a double tap during a lazy load, does nothing.
 */
export function openSheet(sheet: (close: () => void) => VNode): void {
  if (openHost) return;
  const host = (openHost = document.body.appendChild(document.createElement('div')));
  const close = () => {
    removeEventListener('hashchange', close);
    render(null, host);
    host.remove();
    if (openHost === host) openHost = undefined;
  };
  addEventListener('hashchange', close);
  render(sheet(close), host);
}
