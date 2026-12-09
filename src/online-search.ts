import { useEffect, useRef, useState } from 'preact/hooks';
import { resolveShortLink, searchOnline, type Found } from './geocode';
import type { LatLon } from './routing/geo';

/** Photon is fair-use: a call only once typing has stopped this long, and at most one a second (issue 204). */
const WAIT_MS = 400;
const GAP_MS = 1000;

/** Photon's places for `query` while `wanted`; undefined until they come. A newer query cancels the call still running. */
export function useOnlineSearch(query: string, wanted: boolean): Found[] | undefined {
  const [found, setFound] = useState<{ query: string; places: Found[] }>();
  const last = useRef(0);
  useEffect(() => {
    if (!wanted) return;
    const call = new AbortController();
    const lookUp = () => {
      last.current = Date.now();
      searchOnline(query, call.signal)
        .catch(() => [])
        .then((places) => call.signal.aborted || setFound({ query, places }));
    };
    const timer = setTimeout(lookUp, Math.max(WAIT_MS, last.current + GAP_MS - Date.now()));
    return () => {
      clearTimeout(timer);
      call.abort();
    };
  }, [wanted, query]);
  return wanted && found?.query === query ? found.places : undefined;
}

/** The point a Google Maps short link leads to, through the worker; undefined until it answers or without a link. */
export function useShortLink(link: string, workerUrl: string | undefined): LatLon | undefined {
  const [resolved, setResolved] = useState<{ link: string; at: LatLon }>();
  useEffect(() => {
    if (!link || !workerUrl) return;
    const call = new AbortController();
    resolveShortLink(link, workerUrl, call.signal).then(
      (at) => setResolved({ link, at }),
      () => {},
    );
    return () => call.abort();
  }, [link]);
  return resolved?.link === link ? resolved.at : undefined;
}
