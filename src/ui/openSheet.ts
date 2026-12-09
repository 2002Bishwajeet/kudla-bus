import { render, type VNode } from 'preact';

/**
 * Renders a modal sheet in its own root under <body>: moving or removing what opened it would otherwise
 * drop the <dialog> out of the top layer or close it mid-use. A route change closes it, as leaving the screen would.
 */
export function openSheet(sheet: (close: () => void) => VNode): void {
  const host = document.body.appendChild(document.createElement('div'));
  const close = () => {
    removeEventListener('hashchange', close);
    render(null, host);
    host.remove();
  };
  addEventListener('hashchange', close);
  render(sheet(close), host);
}
