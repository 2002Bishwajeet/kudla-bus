import type { BlogRoute } from '../fetch-mangaloreindia';
import { sameRoute } from './drafts';
import { ends, joinByNumber, sameEnds, UNKNOWN_HEADWAY, type Draft } from './route-draft';

export const BLOG_NAME = 'Mangalore India blog';

export interface BlogDisagreement {
  route: string;
  blog: string;
  ours: string;
  differs: 'ends' | 'stop order' | 'not in our data';
}

/** A route as the report names it, with the places its stops are at. */
export interface Shown {
  number: string;
  label: string;
  places: string[];
}

export function blogDrafts(blog: BlogRoute[], shown: Set<string>): { drafts: Draft[]; known: BlogRoute[] } {
  const { joined, own } = joinByNumber(blog, shown);
  return {
    drafts: own.map((b) => ({
      label: `${b.number} (${BLOG_NAME})`,
      number: b.number,
      numberConfidence: 'old',
      operator: 'private',
      names: b.stops,
      headwayText: UNKNOWN_HEADWAY,
      oneWay: false,
      searchNumbers: [],
      blog: true,
    })),
    known: joined,
  };
}

/**
 * Entries under a number we show that none of our routes with that number runs like (`sameRoute`), over the stops
 * `place` locates: it turns a stop name into the value `ours` lists for that place, or undefined.
 */
export function blogDisagreements(known: BlogRoute[], ours: Shown[], place: (name: string) => string | undefined): BlogDisagreement[] {
  return known.flatMap((b): BlogDisagreement[] => {
    const mine = ours.filter((o) => o.number === b.number);
    const blog = b.stops.flatMap((n) => place(n) ?? []).filter((p, i, all) => p !== all[i - 1]);
    const shown = { route: b.number, blog: ends({ names: b.stops }), ours: mine.map((o) => o.label).join('; ') || '—' };
    if (!mine.length) return [{ ...shown, differs: 'not in our data' }];
    if (!mine.some((o) => sameEnds(blog, o.places))) return [{ ...shown, differs: 'ends' }];
    return mine.some((o) => sameRoute(blog, o.places)) ? [] : [{ ...shown, differs: 'stop order' }];
  });
}

/**
 * Each added blog route next to our routes under another number on its corridor: they run like it (`sameRoute`), or
 * MangaluruBus runs the Wikipedia or CSV route of its number under theirs (`sameCorridor`).
 */
export function corridorPairs(added: Shown[], ours: Shown[], sameCorridor: Map<string, string[]>): { blog: string; ours: string }[] {
  return added.flatMap((b) =>
    ours
      .filter((o) => o.number !== b.number && (sameCorridor.get(b.number)?.includes(o.number) || sameRoute(b.places, o.places)))
      .map((o) => ({ blog: b.label, ours: o.label })),
  );
}
