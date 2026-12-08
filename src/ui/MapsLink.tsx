import { t } from '../i18n/t';
import { mapsLink, type MapsMode } from '../maps-link';
import type { Stop } from '../types';
import { NearMe, OpenInNew } from './icons';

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
      {icon ? (
        <NearMe />
      ) : (
        <>
          <OpenInNew />
          {label}
        </>
      )}
    </a>
  );
}

export const MapsLink = ({ stop, name, mode }: MapsLinkProps & { mode: MapsMode }) =>
  anchor(stop, mode, t(LABEL[mode]), name, 'btn-text');

const placeLabel = (stop?: Stop) => t(stop?.approx ? 'maps.find' : LABEL.place);

export const MapsIconLink = ({ stop, name }: MapsLinkProps) => anchor(stop, 'place', placeLabel(stop), name, 'icon-btn', true);

export const FindInMaps = ({ stop, name }: MapsLinkProps) => anchor(stop, 'place', placeLabel(stop), name, 'btn-text');
