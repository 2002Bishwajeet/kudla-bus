import { render, type ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { addStrings } from '../i18n/t';
import type { Route, Stop } from '../types';
import { showSnackbar } from './Snackbar';

const loadSheet = () =>
  Promise.all([import('../screens/FixStop'), import('../i18n/fix.json')]).then(([m, strings]) => {
    addStrings(strings.default);
    return m.FixStop;
  });

let host: HTMLElement | undefined;

interface FixStopButtonProps {
  stop: Stop;
  route?: Route;
  data: NetworkData;
  class: string;
  label?: string;
  children: ComponentChildren;
}

/**
 * Opens the Fix this stop sheet, loaded on first tap so it stays out of the shell. The sheet gets its own
 * root under <body>: a Nearby card is moved or dropped as the location changes, which would otherwise pull
 * the modal <dialog> out of the top layer or close it mid-report.
 */
export function FixStopButton({ stop, route, data, class: cls, label, children }: FixStopButtonProps) {
  const open = () =>
    loadSheet().then(
      (Sheet) => {
        const root = (host ??= document.body.appendChild(document.createElement('div')));
        render(<Sheet stop={stop} route={route} data={data} onClose={() => render(null, root)} />, root);
      },
      () => showSnackbar({ message: 'state.offlineFirst' }),
    );
  return (
    <button class={cls} type="button" aria-label={label} aria-haspopup="dialog" onClick={open}>
      {children}
    </button>
  );
}
