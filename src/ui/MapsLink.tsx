import { t } from '../i18n/t';
import { mapsLink, type MapsMode } from '../maps-link';
import type { Stop } from '../types';
import { NearMe } from './icons';

interface MapsLinkProps {
  stop?: Stop;
  name: string;
}

const LABEL = { directions: 'maps.directions', place: 'maps.open' } as const;

function anchor(stop: Stop | undefined, mode: MapsMode, label: string, name: string, cls: string, icon?: boolean) {
  const url = mapsLink(stop, mode);
  if (!url) return null;
  return (
    <a class={cls} href={url} target="_blank" rel="noopener" aria-label={`${label}: ${name}`}>
      {icon ? <NearMe /> : label}
    </a>
  );
}

export const MapsLink = ({ stop, name, mode }: MapsLinkProps & { mode: MapsMode }) =>
  anchor(stop, mode, t(LABEL[mode]), name, 'btn-text');

export const MapsIconLink = ({ stop, name }: MapsLinkProps) => anchor(stop, 'place', t(LABEL.place), name, 'icon-btn', true);

/** For a stop only approximately located, where the link searches Google Maps for it by name. */
export const FindInMaps = ({ stop, name }: MapsLinkProps) => anchor(stop, 'place', t('maps.find'), name, 'btn-text');
