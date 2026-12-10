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

export function corridorPairs(added: Shown[], ours: Shown[], sameCorridor: Map<string, string[]>): { route: string; ours: string }[] {
  return added.flatMap((b) =>
    ours
      .filter((o) => o.number !== b.number && (sameCorridor.get(b.number)?.includes(o.number) || sameRoute(b.places, o.places)))
      .map((o) => ({ route: b.label, ours: o.label })),
  );
}
