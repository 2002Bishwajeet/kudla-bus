import { placeOf, type NetworkData } from './data';
import { pointText } from './geocode';
import { t, type Lang } from './i18n/t';
import { href, type Ref } from './router';
import type { LatLon } from './routing/geo';
import type { SearchKind } from './routing/search';
import type { NamedPlace, Stop } from './types';

export const stopName = (s: Stop, lang: Lang): string => s.name[lang] || s.name.en;

export function labelOf(data: NetworkData, kind: SearchKind, id: string, lang: Lang): string | undefined {
  if (kind === 'stop') {
    const s = data.stopById.get(id);
    return s && stopName(s, lang);
  }
  if (kind === 'place') {
    const p: Partial<NamedPlace> | undefined = placeOf(data, id);
    return p && ((lang !== 'en' && p[lang]) || p.name || t('search.pinned'));
  }
  return data.routeById.get(id)?.number;
}

/** The name a pin or recent is listed under, undefined when unknown; an unnamed spot's carries its point, so two spots read apart. */
export function pinName(data: NetworkData, { kind, id }: { kind: SearchKind; id: string }, lang: Lang): string | undefined {
  const label = labelOf(data, kind, id, lang);
  const spot = kind === 'place' ? placeOf(data, id) : undefined;
  return spot && !spot.name ? `${label} (${pointText(spot)})` : label;
}

/** A stop's name, or its id when the data no longer has it. */
export const stopLabel = (data: NetworkData, id: string, lang: Lang): string => labelOf(data, 'stop', id, lang) || id;

export const targetOf = (kind: SearchKind, id: string, from?: Ref): string =>
  kind === 'route' ? href({ name: 'route', params: { id } }) : href({ name: 'plan', params: { to: { kind, id }, from } });

export function coordsOf(data: NetworkData, kind: SearchKind, id: string): (LatLon & Pick<Stop, 'approx'>) | undefined {
  return kind === 'stop' ? data.stopById.get(id) : kind === 'place' ? placeOf(data, id) : undefined;
}
