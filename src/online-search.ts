import { useEffect, useState } from 'preact/hooks';
import { directionsTo, isShortLink, resolveShortLink, searchOnline, spotId, type Found } from './geocode';
import type { LatLon } from './routing/geo';
import { normalise } from './routing/normalise';
import { EXACT, type SearchResult } from './routing/search';

const TYPING_PAUSE_MS = 400;
const PHOTON_MIN_GAP_MS = 1000;
const photonGate = { last: 0 };

/** Photon's places, or 'failed' when it could not be reached or refused. */
export type OnlineAnswer = Found[] | 'failed';

/**
 * Asks Photon for `query` once typing pauses and at least a second after the last call (`gate.last`, shared across calls).
 * The returned cancel stops the wait or aborts the call; a cancelled call never answers.
 */
export function lookUpLater(query: string, gate: { last: number }, answer: (found: OnlineAnswer) => void): () => void {
  const call = new AbortController();
  const timer = setTimeout(
    () => {
      gate.last = Date.now();
      searchOnline(query, call.signal).then(
        (places) => call.signal.aborted || answer(places),
        () => call.signal.aborted || answer('failed'),
      );
    },
    Math.max(TYPING_PAUSE_MS, gate.last + PHOTON_MIN_GAP_MS - Date.now()),
  );
  return () => {
    clearTimeout(timer);
    call.abort();
  };
}

/** Photon's answer for `query` while `wanted`, undefined until it comes; `retry` asks again. */
export function useOnlineSearch(query: string, wanted: boolean): { answer?: OnlineAnswer; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<{ key: string; answer: OnlineAnswer }>();
  const key = `${attempt}:${query}`;
  useEffect(() => {
    if (wanted) return lookUpLater(query, photonGate, (answer) => setFound({ key, answer }));
  }, [wanted, key]);
  return { answer: wanted && found?.key === key ? found.answer : undefined, retry: () => setAttempt((n) => n + 1) };
}

type Target = Pick<SearchResult, 'kind' | 'id'>;

/** The one stop or place `name` stands for: its only exact match offline, else Photon's only exact match; undefined when not one. */
export async function findNamed(
  name: string,
  offline: (name: string) => SearchResult[],
  signal?: AbortSignal,
  gate = photonGate,
): Promise<Target | undefined> {
  const exact = offline(name).filter((r) => r.score >= EXACT && r.kind !== 'route');
  if (exact.length) return exact.length === 1 ? { kind: exact[0].kind, id: exact[0].id } : undefined;
  const online = await new Promise<OnlineAnswer>((answer) => {
    const cancel = lookUpLater(name, gate, answer);
    signal?.addEventListener('abort', cancel);
  });
  const same = online === 'failed' ? [] : online.filter((p) => normalise(p.name) === normalise(name));
  return same.length === 1 ? { kind: 'place', id: spotId(same[0], same[0].name) } : undefined;
}

/** Where a link leads: its point, `find`'s place for the name its destination starts with, or that name to search for. */
export async function linkTarget(
  to: LatLon | { name: string },
  find: (name: string) => Promise<Target | undefined>,
): Promise<Target | string> {
  if (!('name' in to)) return { kind: 'place', id: spotId(to) };
  const name = to.name.split(',')[0].trim();
  return (await find(name)) ?? name;
}

/** Whether `text` is a link `useLinkTarget` reads: a Google Maps short link or a directions URL naming its destination. */
export const isNamingLink = (text: string): boolean => isShortLink(text) || !!directionsTo(text);

/**
 * Where a pasted short link (through the worker) or names-only directions URL leads: 'reading' until known, 'failed' when it can't be.
 * A destination with no single match goes to `onName` to search that name.
 */
export function useLinkTarget(
  link: string,
  workerUrl: string | undefined,
  find: (name: string, signal: AbortSignal) => Promise<Target | undefined>,
  onName: (name: string) => void,
): Target | 'reading' | 'failed' | undefined {
  const [resolved, setResolved] = useState<{ link: string; at: Target | 'failed' }>();
  const named = link && directionsTo(link);
  useEffect(() => {
    if (!link || (!named && !workerUrl)) return;
    const call = new AbortController();
    (named ? Promise.resolve({ name: named }) : resolveShortLink(link, workerUrl!, call.signal))
      .then((to) => linkTarget(to, (name) => find(name, call.signal)))
      .then(
        (at) => call.signal.aborted || (typeof at === 'string' ? onName(at) : setResolved({ link, at })),
        () => call.signal.aborted || setResolved({ link, at: 'failed' }),
      );
    return () => call.abort();
  }, [link]);
  if (!link) return undefined;
  if (!named && !workerUrl) return 'failed';
  return resolved?.link === link ? resolved.at : 'reading';
}
