import type { BlogRoute } from '../fetch-mangaloreindia';
import { sameRoute } from './drafts';
import { ends, sameEnds, UNKNOWN_HEADWAY, type Draft } from './route-draft';

export const BLOG_NAME = 'Mangalore India blog';

export interface BlogDisagreement {
  route: string;
  blog: string;
  ours: string;
  differs: 'number' | 'ends' | 'stop order' | 'not in our data';
}

export function blogDrafts(blog: BlogRoute[], taken: Set<string>): { drafts: Draft[]; known: BlogRoute[] } {
  return {
    drafts: blog
      .filter((b) => !taken.has(b.number))
      .map((b) => ({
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
    known: blog.filter((b) => taken.has(b.number)),
  };
}

/**
 * Entries under a number we show that none of our routes with that number runs like (`sameRoute`), over the stops
 * `place` locates: it turns a stop name into the value `ours` lists for that place, or undefined. An entry under a
 * number `retired` maps to the MangaluruBus routes that run it, and we show none, differs by number.
 */
export function blogDisagreements(
  known: BlogRoute[],
  ours: { number: string; label: string; places: string[] }[],
  place: (name: string) => string | undefined,
  retired: Map<string, string[]>,
): BlogDisagreement[] {
  return known.flatMap((b): BlogDisagreement[] => {
    const mine = ours.filter((o) => o.number === b.number);
    const blog = b.stops.flatMap((n) => place(n) ?? []).filter((p, i, all) => p !== all[i - 1]);
    const shown = { route: b.number, blog: ends({ names: b.stops }), ours: mine.map((o) => o.label).join('; ') || '—' };
    const runBy = retired.get(b.number);
    if (!mine.length && runBy) return [{ ...shown, ours: runBy.join('; '), differs: 'number' }];
    if (!mine.length) return [{ ...shown, differs: 'not in our data' }];
    if (!mine.some((o) => sameEnds(blog, o.places))) return [{ ...shown, differs: 'ends' }];
    return mine.some((o) => sameRoute(blog, o.places)) ? [] : [{ ...shown, differs: 'stop order' }];
  });
}
