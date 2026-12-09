// public/data/places.json: every named place, fetched the first time it is needed and cached by the service worker.
import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from './data';
import type { NamedPlace, PlacesFile } from './types';

let pending: Promise<NamedPlace[]> | undefined;

function fetchPlaces(): Promise<NamedPlace[]> {
  if (!pending) {
    pending = fetch(import.meta.env.BASE_URL + 'data/places.json')
      .then((r) => {
        if (!r.ok) throw new Error(`places.json: ${r.status}`);
        return r.json() as Promise<PlacesFile>;
      })
      .then((file) => file.places);
    pending.catch(() => (pending = undefined));
  }
  return pending;
}

/** The places, also added to `data.placeById` so links, labels and Plan find them like network.json's places. */
export async function loadPlaces(data: NetworkData): Promise<NamedPlace[]> {
  const places = await fetchPlaces();
  for (const p of places) if (!data.placeById.has(p.id)) data.placeById.set(p.id, p);
  return places;
}

/** Loads the places once `wanted`; undefined until they arrive, or for good when offline before the first load. */
export function usePlaces(data: NetworkData, wanted = true): NamedPlace[] | undefined {
  const [places, setPlaces] = useState<NamedPlace[]>();
  useEffect(() => {
    if (!wanted || places) return;
    let live = true;
    loadPlaces(data).then(
      (p) => live && setPlaces(p),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [data, wanted]);
  return places;
}
