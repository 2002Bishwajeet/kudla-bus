// The data build on the committed snapshots: coverage, manual coordinates and determinism (#50).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { build, buildData, ROOT } from '../scripts/build-data';
import type { ManualStop } from '../scripts/data/match';
import type { SlimElement } from '../scripts/fetch-raw';
import { haversine } from '../src/routing/geo';

const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

describe('npm run data:build', () => {
  test('locates at least 85% of route-stop references', () => {
    const { counts } = build().report;
    expect(counts.stopRefsLocated / counts.stopRefs).toBeGreaterThanOrEqual(0.85);
  });

  test('takes every manual coordinate from an OSM feature it cites by id', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const snapshot = new Map(elements.map((e) => [`${e.type} ${e.id}`, e]));
    for (const s of read('data/manual/stops.json') as ManualStop[]) {
      const id = /^osm ((node|way|relation) \d+)$/.exec(s.source)?.[1];
      expect(id, `${s.name}: source "${s.source}"`).toBeDefined();
      const el = snapshot.get(id!);
      if (el?.lat !== undefined && el.lon !== undefined) expect(haversine(s, { lat: el.lat, lon: el.lon }), `${s.name} → ${s.source}`).toBeLessThan(50);
    }
  });

  test('writes the same network.json and report.md on every run', () => {
    const [a, b] = [buildData(), buildData()];
    expect(a.network === b.network && a.report === b.report).toBe(true);
  });
});
