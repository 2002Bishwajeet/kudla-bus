import type { NetworkData } from './data';
import type { Ref } from './router';
import type { LatLon } from './routing/geo';
import type { Stop } from './types';

const spot = (id: string, label: string, at: LatLon): Stop => ({ id, name: { en: label }, lat: at.lat, lon: at.lon, aliases: [] });

/** The ends of a walk-only trip, for its card and Maps link. No `from` means the walk starts at the phone's position. */
export function walkEnds(
  data: Pick<NetworkData, 'stopById' | 'network'>,
  ends: { from?: Ref; to?: Ref },
  here: { name: string; at: LatLon },
): { from?: Stop; to: Stop } {
  const end = (r: Ref): Stop => {
    if (r.kind === 'stop') return data.stopById.get(r.id)!;
    const place = data.network.places[+r.id];
    return spot(`${r.kind}:${r.id}`, place.name, place);
  };
  return { from: ends.from && end(ends.from), to: ends.to ? end(ends.to) : spot('here', here.name, here.at) };
}
