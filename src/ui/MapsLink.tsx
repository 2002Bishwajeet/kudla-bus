import { t } from '../i18n/t';
import { mapsLink, type MapsMode } from '../maps-link';
import type { Stop } from '../types';
import { NearMe, OpenInNew } from './icons';

interface MapsLinkProps {
  stop?: Stop;
  name: string;
  mode: MapsMode;
}

const label = (stop: Stop | undefined, mode: MapsMode) =>
  t(mode === 'directions' ? 'maps.directions' : stop?.approx ? 'maps.find' : 'maps.open');

function anchor({ stop, name, mode }: MapsLinkProps, cls: string, icon?: boolean) {
  const url = mapsLink(stop, mode);
  if (!url) return null;
  const text = label(stop, mode);
  return (
    <a class={cls} href={url} target="_blank" rel="noopener" aria-label={`${text}: ${name}`}>
      {icon ? (
        <NearMe />
      ) : (
        <>
          <OpenInNew />
          {text}
        </>
      )}
    </a>
  );
}

export const MapsLink = (props: MapsLinkProps) => anchor(props, 'btn-text');

export const MapsIconLink = ({ stop, name }: Omit<MapsLinkProps, 'mode'>) => anchor({ stop, name, mode: 'place' }, 'icon-btn', true);
