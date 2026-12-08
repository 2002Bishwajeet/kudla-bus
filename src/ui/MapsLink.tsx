import { t } from '../i18n/t';
import { mapsLink, type MapsMode } from '../maps-link';
import type { LatLon } from '../routing/geo';
import { NearMe } from './icons';

interface MapsLinkProps {
  stop?: LatLon;
  name: string;
}

const LABEL = { directions: 'maps.directions', place: 'maps.open' } as const;

function anchor(stop: LatLon | undefined, mode: MapsMode, name: string, cls: string, icon?: boolean) {
  const url = mapsLink(stop, mode);
  if (!url) return null;
  const label = t(LABEL[mode]);
  return (
    <a class={cls} href={url} target="_blank" rel="noopener" aria-label={`${label}: ${name}`}>
      {icon ? <NearMe /> : label}
    </a>
  );
}

export const MapsLink = ({ stop, name, mode }: MapsLinkProps & { mode: MapsMode }) =>
  anchor(stop, mode, name, 'btn-text');

export const MapsIconLink = ({ stop, name }: MapsLinkProps) => anchor(stop, 'place', name, 'icon-btn', true);
