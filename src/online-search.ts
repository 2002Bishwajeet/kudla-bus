import { useEffect, useRef, useState } from 'preact/hooks';
import { resolveShortLink, searchOnline, type Found } from './geocode';
import type { LatLon } from './routing/geo';

const TYPING_PAUSE_MS = 400;
const PHOTON_MIN_GAP_MS = 1000;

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
  const gate = useRef({ last: 0 });
  const key = `${attempt}:${query}`;
  useEffect(() => {
    if (wanted) return lookUpLater(query, gate.current, (answer) => setFound({ key, answer }));
  }, [wanted, key]);
  return { answer: wanted && found?.key === key ? found.answer : undefined, retry: () => setAttempt((n) => n + 1) };
}

/** A pasted Google Maps short link's point, through the worker: 'reading' until it answers, 'failed' when it can't. */
export function useShortLink(link: string, workerUrl: string | undefined): LatLon | 'reading' | 'failed' | undefined {
  const [resolved, setResolved] = useState<{ link: string; at: LatLon | 'failed' }>();
  useEffect(() => {
    if (!link || !workerUrl) return;
    const call = new AbortController();
    resolveShortLink(link, workerUrl, call.signal).then(
      (at) => setResolved({ link, at }),
      () => call.signal.aborted || setResolved({ link, at: 'failed' }),
    );
    return () => call.abort();
  }, [link]);
  if (!link) return undefined;
  if (!workerUrl) return 'failed';
  return resolved?.link === link ? resolved.at : 'reading';
}
