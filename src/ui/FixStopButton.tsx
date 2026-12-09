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

let sheetRoot: HTMLElement | undefined;

interface FixStopButtonProps {
  stop: Stop;
  route?: Route;
  data: NetworkData;
  class: string;
  label?: string;
  children: ComponentChildren;
}

/** Opens the Fix this stop sheet, loaded on first tap so it stays out of the shell. */
export function FixStopButton({ stop, route, data, class: cls, label, children }: FixStopButtonProps) {
  const open = () =>
    loadSheet().then(
      (Sheet) => {
        const root = (sheetRoot ??= document.body.appendChild(document.createElement('div')));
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
