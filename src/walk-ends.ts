import type { NetworkData } from './data';
import type { Ref } from './router';
import type { Stop } from './types';

/** The ends of a walk-only trip, for its card and Maps link. No `from` means the walk starts at the phone's position. */
export function walkEnds(
  data: Pick<NetworkData, 'stopById' | 'placeById'>,
  ends: { from?: Ref; to: Ref },
): { from?: Stop; to: Stop } {
  const end = (r: Ref): Stop => {
    if (r.kind === 'stop') return data.stopById.get(r.id)!;
    const place = data.placeById.get(r.id)!;
    return { id: `${r.kind}:${r.id}`, name: { en: place.name }, lat: place.lat, lon: place.lon, aliases: [] };
  };
  return { from: ends.from && end(ends.from), to: end(ends.to) };
}
