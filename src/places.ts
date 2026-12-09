import { fetchDataOnce, useLoad, type NetworkData } from './data';
import type { NamedPlace, PlacesFile } from './types';

/** The places, also added to `data.placeById` so links, labels and Plan find them like network.json's places. */
async function loadPlaces(data: NetworkData): Promise<NamedPlace[]> {
  const { places } = await fetchDataOnce<PlacesFile>('places.json');
  for (const p of places) if (!data.placeById.has(p.id)) data.placeById.set(p.id, p);
  return places;
}

/** Loads places.json once `wanted`. */
export const usePlaces = (data: NetworkData, wanted = true) => useLoad(() => loadPlaces(data), wanted);
