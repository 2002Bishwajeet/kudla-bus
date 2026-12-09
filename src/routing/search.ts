// Hand-rolled offline live search (docs/SPEC.md → Live search). The index is built at build time into
// network.json; trigrams are derived once at load time, which keeps the shipped JSON small.
import type { NamedPlace } from '../types';
import { normalise } from './normalise';

export type SearchKind = 'stop' | 'place' | 'route';
export interface SearchEntry {
  kind: SearchKind;
  id: string;
  names: string[]; // all languages, aliases, route numbers
}
export interface SearchResult {
  kind: SearchKind;
  id: string;
  score: number; // 3 exact, 2 prefix, 1 spelling variant, (0, 1] trigram similarity (Dice)
}
export interface LatLon {
  lat: number;
  lon: number;
}
export interface SearchOptions {
  near?: LatLon;
  coords?: (kind: SearchKind, id: string) => LatLon | undefined;
  limit?: number;
}

/** Compact JSON: `k` has one letter per entry (s/p/r), `t[i]` is entry i's normalised names joined by "|". */
export interface SearchIndex {
  k: string;
  ids: string[];
  t: string[];
}

const KINDS: Record<string, SearchKind> = { s: 'stop', p: 'place', r: 'route' };
const EXACT = 3;
const PREFIX = 2;
const VARIANT = 1;
const MIN_OVERLAP = 0.6; // share of the query's trigrams a fuzzy match must contain
const MAX_RESULTS = 20;

export function buildSearchIndex(entries: SearchEntry[]): SearchIndex {
  return {
    k: entries.map((e) => e.kind[0]).join(''),
    ids: entries.map((e) => e.id),
    t: entries.map((e) => Array.from(new Set(e.names.map(normalise).filter(Boolean))).join('|')),
  };
}

function trigrams(term: string): Set<string> {
  const out = new Set<string>();
  for (const word of term.split(' ')) {
    const c = Array.from(` ${word} `);
    for (let i = 0; i + 3 <= c.length; i++) out.add(c[i] + c[i + 1] + c[i + 2]);
  }
  return out;
}

const foldSpellings = (term: string) =>
  term
    .replace(/oo/g, 'u')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/([a-z])y(?= |$)/g, '$1i');

interface Term {
  text: string;
  folded: string;
  entry: number;
  grams: number;
}
interface Prepared {
  terms: Term[];
  byGram: Map<string, number[]>;
}

const cache = new WeakMap<SearchIndex, Prepared>();

function prepare(index: SearchIndex): Prepared {
  let p = cache.get(index);
  if (p) return p;
  p = { terms: [], byGram: new Map() };
  for (let entry = 0; entry < index.t.length; entry++) {
    for (const text of index.t[entry] ? index.t[entry].split('|') : []) {
      const folded = foldSpellings(text);
      const grams = trigrams(folded);
      for (const g of grams) {
        const list = p.byGram.get(g);
        if (list) list.push(p.terms.length);
        else p.byGram.set(g, [p.terms.length]);
      }
      p.terms.push({ text, folded, entry, grams: grams.size });
    }
  }
  cache.set(index, p);
  return p;
}

/** Equirectangular distance in metres; plenty for ranking within a city. */
function metres(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** Whether a word of `text` starts with `q`; both already normalised. */
export const atWordStart = (text: string, q: string): boolean => text.startsWith(q) || text.includes(` ${q}`);

export function search(index: SearchIndex, text: string, opts: SearchOptions = {}): SearchResult[] {
  const q = normalise(text);
  if (!q) return [];
  const { terms, byGram } = prepare(index);
  const fq = foldSpellings(q);

  // Best (score, matched term length) per entry.
  const best = new Map<number, { score: number; len: number }>();
  const offer = (entry: number, score: number, len: number) => {
    const b = best.get(entry);
    if (!b || score > b.score || (score === b.score && len < b.len)) best.set(entry, { score, len });
  };

  terms.forEach((t) => {
    if (t.text === q) offer(t.entry, EXACT, t.text.length);
    else if (atWordStart(t.text, q)) offer(t.entry, PREFIX, t.text.length);
    else if (atWordStart(t.folded, fq)) offer(t.entry, VARIANT, t.text.length);
  });

  const qGrams = trigrams(fq);
  if (Array.from(q).length >= 3) {
    const shared = new Map<number, number>();
    for (const g of qGrams) for (const ti of byGram.get(g) ?? []) shared.set(ti, (shared.get(ti) ?? 0) + 1);
    shared.forEach((n, ti) => {
      const t = terms[ti];
      if (n / qGrams.size >= MIN_OVERLAP) offer(t.entry, (2 * n) / (qGrams.size + t.grams), t.text.length);
    });
  }

  const { near, coords } = opts;
  const dist = (entry: number) => {
    const c = near && coords?.(KINDS[index.k[entry]], index.ids[entry]);
    return near && c ? metres(near, c) : Infinity;
  };
  const ranked = Array.from(best, ([entry, b]) => ({ entry, ...b, d: near ? dist(entry) : 0 }));
  ranked.sort((a, b) => b.score - a.score || a.d - b.d || a.len - b.len || a.entry - b.entry);
  return ranked
    .slice(0, Math.min(opts.limit ?? MAX_RESULTS, MAX_RESULTS))
    .map((r) => ({ kind: KINDS[index.k[r.entry]], id: index.ids[r.entry], score: r.score }));
}

const TYPO_MIN_LENGTH = 5;

/** Whether a becomes b by one insertion, deletion or substitution, or not at all. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}

const wordScore = (q: string, word: string): number =>
  word.startsWith(q) ? PREFIX : q.length >= TYPO_MIN_LENGTH && (withinOneEdit(q, word) || withinOneEdit(q, word.slice(0, q.length))) ? VARIANT : 0;

const placeNames = new WeakMap<NamedPlace[], string[][]>();

/**
 * Search places.json: every query word starts a word of one of the place's names, or is one edit from one when it
 * has 5 or more letters. Ranked exact > all prefixes > with a typo, then by distance, then by shorter name.
 */
export function searchPlaces(places: NamedPlace[], text: string, opts: Pick<SearchOptions, 'near' | 'limit'> = {}): SearchResult[] {
  const q = normalise(text);
  if (!q) return [];
  const qWords = q.split(' ');
  let names = placeNames.get(places);
  if (!names) placeNames.set(places, (names = places.map((p) => [p.name, p.kn, p.hi].filter((n): n is string => !!n).map(normalise))));
  const ranked: { i: number; score: number; d: number }[] = [];
  names.forEach((forms, i) => {
    let score = 0;
    for (const name of forms) {
      const words = name.split(' ');
      const s = name === q ? EXACT : Math.min(...qWords.map((qw) => Math.max(0, ...words.map((w) => wordScore(qw, w)))));
      score = Math.max(score, s);
    }
    if (score) ranked.push({ i, score, d: opts.near ? metres(opts.near, places[i]) : 0 });
  });
  ranked.sort((a, b) => b.score - a.score || a.d - b.d || places[a.i].name.length - places[b.i].name.length || a.i - b.i);
  return ranked.slice(0, Math.min(opts.limit ?? MAX_RESULTS, MAX_RESULTS)).map((r) => ({ kind: 'place' as const, id: places[r.i].id, score: r.score }));
}

const tier = (score: number) => (score >= PREFIX ? score : VARIANT);

/**
 * network.json's and places.json's matches merged by tier, exact > prefix > fuzzy, network first at equal tier,
 * MAX_RESULTS in all (docs/SPEC.md → Live search).
 */
export function searchAll(index: SearchIndex, places: NamedPlace[] | undefined, text: string, opts: SearchOptions = {}): SearchResult[] {
  const network = search(index, text, opts);
  if (!places) return network;
  return [...network, ...searchPlaces(places, text, { near: opts.near })].sort((a, b) => tier(b.score) - tier(a.score)).slice(0, MAX_RESULTS);
}
