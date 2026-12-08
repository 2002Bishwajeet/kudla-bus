import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MAX_BODY, countsOf, diffNetworks, renderDiff, type NetworkLike } from '../scripts/data-diff';
import type { Route, Stop } from '../src/types';

const stop = (id: string, lat: number, lon: number): Stop => ({ id, name: { en: id.toUpperCase() }, lat, lon, aliases: [] });
const route = (id: string, number: string, stopIds: string[]): Route => ({
  id,
  number,
  numberConfidence: 'current',
  operator: 'private',
  from: stopIds[0],
  to: stopIds[stopIds.length - 1],
  stopIds,
  headwayText: 'Irregular',
  oneWay: false,
});

// 0.001 degrees of latitude is about 111 m.
const before: NetworkLike = {
  stops: [stop('a', 12.9, 74.8), stop('b', 12.91, 74.8), stop('c', 12.92, 74.8), stop('gone', 12.93, 74.8), stop('near', 12.94, 74.8)],
  routes: [route('r1', '1', ['a', 'b']), route('r2', '2', ['b', 'c']), route('r3', '3A', ['a', 'c']), route('r4', '4', ['a', 'gone'])],
};
const after: NetworkLike = {
  stops: [stop('a', 12.9, 74.8), stop('b', 12.911, 74.8), stop('c', 12.92, 74.8), stop('near', 12.94003, 74.8), stop('new', 12.95, 74.8)],
  routes: [route('r1', '1', ['a', 'b']), route('r2x', '2B', ['b', 'c']), route('r3', '3A', ['a', 'c']), route('r5', '5', ['a', 'new'])],
};

const report = (routesOut: number, matched: number) =>
  [
    '# Data build report',
    '',
    '## Counts',
    '',
    '|  | Count |',
    '| --- | ---: |',
    `| Routes out | ${routesOut} |`,
    `| Stop names matched (36%) | ${matched} |`,
    '| Pipe \\| name | 7 |',
    '',
    '## Unmatched stop names',
    '',
    '| Name |',
    '| --- |',
    '| Lalbagh |',
    '',
  ].join('\n');

describe('diffNetworks', () => {
  const d = diffNetworks(before, after);

  test('routes added and removed by id', () => {
    expect(d.routesAdded.map((r) => r.id)).toEqual(['r5']);
    expect(d.routesRemoved.map((r) => r.id)).toEqual(['r4']);
  });

  test('a route under a new number with the same ends and the same stops is renumbered, not added and removed', () => {
    expect(d.routesRenumbered).toEqual([{ from: '2', to: '2B' }]);
  });

  test('renumbered needs the same ends, either way round, and at least 70% of the old stops in order', () => {
    const old: NetworkLike = { stops: [], routes: [route('x', '9', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])] };
    const renumbered = (stopIds: string[]) => diffNetworks(old, { stops: [], routes: [route('y', '8', stopIds)] }).routesRenumbered;
    expect(renumbered(['a', 'b', 'c', 'd', 'e', 'f', 'x', 'y', 'z', 'j'])).toEqual([{ from: '9', to: '8' }]);
    expect(renumbered(['j', 'i', 'h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'])).toEqual([{ from: '9', to: '8' }]);
    expect(renumbered(['a', 'b', 'c', 'd', 'e', 'w', 'x', 'y', 'z', 'j'])).toEqual([]);
    expect(renumbered(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'k'])).toEqual([]);
  });

  test('stops added, removed, and moved by more than 50 m only', () => {
    expect(d.stopsAdded.map((s) => s.id)).toEqual(['new']);
    expect(d.stopsRemoved.map((s) => s.id)).toEqual(['gone']);
    expect(d.stopsMoved.map((m) => m.id)).toEqual(['b']);
    expect(d.stopsMoved[0].meters).toBeGreaterThan(100);
    expect(d.stopsMoved[0].meters).toBeLessThan(120);
  });

  test('identical networks have no changes', () => {
    const none = diffNetworks(before, before);
    expect(Object.values(none).every((v) => v.length === 0)).toBe(true);
  });

  test('swapped numbers pair as one renumbering', () => {
    const x: NetworkLike = { stops: [], routes: [route('x', '9', ['a', 'b'])] };
    const y: NetworkLike = { stops: [], routes: [route('y', '8', ['a', 'b'])] };
    expect(diffNetworks(x, y).routesRenumbered).toEqual([{ from: '9', to: '8' }]);
  });

  test('a stop or route the refresh gave a new id is neither removed nor added, and a renumbering is found through both', () => {
    const was: NetworkLike = {
      stops: [stop('ladyhill', 12.9, 74.8), stop('b', 12.91, 74.8), stop('c', 12.92, 74.8)],
      routes: [route('45c', '45C', ['ladyhill', 'b']), route('9', '9', ['b', 'c', 'ladyhill'])],
    };
    const now = (route9: Record<string, string>): NetworkLike => ({
      stops: [stop('lady-hill', 12.9, 74.8), stop('b', 12.91, 74.8), stop('c', 12.92, 74.8)],
      routes: [route('45c-lady-hill-b', '45C', ['lady-hill', 'b']), route('45c-c-b', '45C', ['c', 'b']), route('8', '8', ['b', 'c', 'lady-hill'])],
      moved: { stop: { ladyhill: 'lady-hill' }, place: {}, route: { '45c': '45c-lady-hill-b', ...route9 } },
    });
    for (const route9 of [{}, { '9': '8' }] as Record<string, string>[]) {
      const d = diffNetworks(was, now(route9));
      expect([d.stopsAdded, d.stopsRemoved, d.stopsMoved, d.routesRemoved]).toEqual([[], [], [], []]);
      expect(d.routesAdded.map((r) => r.id)).toEqual(['45c-c-b']);
      expect(d.routesRenumbered).toEqual([{ from: '9', to: '8' }]);
    }
  });
});

describe('countsOf', () => {
  test('reads the Counts table, drops the percentage, unescapes pipes, ignores later tables', () => {
    expect(countsOf(report(163, 105))).toEqual(
      new Map([
        ['Routes out', 163],
        ['Stop names matched', 105],
        ['Pipe | name', 7],
      ]),
    );
  });

  test('no Counts section gives an empty map', () => {
    expect(countsOf('# nothing')).toEqual(new Map());
  });
});

describe('renderDiff', () => {
  const md = renderDiff(before, after, report(160, 100), report(163, 105));

  test('lists every change group', () => {
    expect(md).toContain('Routes added (1)');
    expect(md).toContain('`5`');
    expect(md).toContain('Routes removed (1)');
    expect(md).toContain('Routes renumbered (1)');
    expect(md).toContain('`2` to `2B`');
    expect(md).toContain('Stops added (1)');
    expect(md).toContain('Stops removed (1)');
    expect(md).toContain('Stops moved more than 50 m (1)');
  });

  test('shows report counts before and after, with the change', () => {
    expect(md).toMatch(/\| Routes out \| 160 \| 163 \| \+3 \|/);
    expect(md).toMatch(/\| Stop names matched \| 100 \| 105 \| \+5 \|/);
  });

  test('puts the full new report in a details block', () => {
    expect(md).toContain('<details>');
    expect(md).toContain('## Unmatched stop names');
    expect(md).toContain('</details>');
  });

  test('says so when nothing changed', () => {
    expect(renderDiff(before, before, report(1, 1), report(1, 1))).toContain('No route or stop changes.');
  });

  test('long lists are capped and the body stays under the GitHub limit', () => {
    const many: NetworkLike = { stops: Array.from({ length: 3000 }, (_, i) => stop(`s${i}`, 12.9 + i * 1e-4, 74.8)), routes: [] };
    const bigReport = report(1, 1) + '| x |\n'.repeat(20000);
    const out = renderDiff({ stops: [], routes: [] }, many, report(1, 1), bigReport);
    expect(out).toContain('and 2950 more');
    expect(out.length).toBeLessThanOrEqual(MAX_BODY);
    expect(out).toContain('</details>');
    expect(out).toContain('truncated');
  });
});

describe('monthly-data workflow', () => {
  const wf = readFileSync('.github/workflows/monthly-data.yml', 'utf8');
  const at = (s: string) => {
    const i = wf.indexOf(s);
    expect(i, `missing: ${s}`).toBeGreaterThan(-1);
    return i;
  };

  test('runs on the 1st of each month at 03:00 and by hand', () => {
    expect(wf).toMatch(/schedule:\s*\n\s*- cron: '0 3 1 \* \*'/);
    expect(wf).toMatch(/^\s*workflow_dispatch:/m);
  });

  test('has only the permissions it needs', () => {
    expect(wf).toMatch(/permissions:\s*\n\s*contents: write\s*\n\s*pull-requests: write/);
  });

  test('installs, fetches, builds, tests, then diffs and opens the PR', () => {
    const order = ['npm ci', 'npm run data:fetch', 'npm run data:build', 'npm test', 'scripts/data-diff.ts', 'gh pr create'].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test('labels the PR data and hold, uses a monthly branch, never merges or deploys', () => {
    expect(wf).toContain('--label data');
    expect(wf).toContain('--label hold');
    expect(wf).toContain('data/refresh-');
    expect(wf).not.toMatch(/gh pr merge|--auto|deploy/);
  });

  test('pushes and opens the PR with DATA_PR_TOKEN so CI triggers, and warns in the body when it is absent', () => {
    expect(wf).toContain('GH_TOKEN: ${{ secrets.DATA_PR_TOKEN || github.token }}');
    expect(wf).toMatch(/uses: actions\/checkout@v5\s*\n\s*with:\s*\n\s*token: \$\{\{ secrets\.DATA_PR_TOKEN \|\| github\.token \}\}/);
    expect(wf).toContain('CI_WILL_RUN: ${{ secrets.DATA_PR_TOKEN != \'\' }}');
    expect(wf).toContain('CI has not run on this PR');
    expect(at('CI has not run on this PR')).toBeLessThan(at('gh pr create'));
  });

  test('has no attribution lines', () => {
    expect(wf).not.toMatch(/co-authored-by|generated with|claude/i);
  });

  test('is well-formed: no tabs, top-level keys present', () => {
    expect(wf).not.toContain('\t');
    for (const k of ['name:', 'on:', 'permissions:', 'jobs:']) expect(wf).toMatch(new RegExp(`^${k}`, 'm'));
  });

  // No YAML parser is a dependency; this catches hand-edit mistakes locally, and CI runs actionlint on every workflow.
  test('is well-formed: 2-space indentation, balanced expressions, steps are list items', () => {
    const lines = wf.split('\n');
    lines.forEach((l, i) => {
      if (l.trim() === '') return;
      const indent = l.length - l.trimStart().length;
      expect(indent % 2, `odd indentation on line ${i + 1}: ${l}`).toBe(0);
    });
    expect(wf.split('${{').length).toBe(wf.split('}}').length);
    expect(wf.match(/^\s*\$\{\{/gm), 'expression at line start must be quoted').toBeNull();
    const stepsAt = lines.findIndex((l) => l === '    steps:');
    expect(stepsAt).toBeGreaterThan(-1);
    for (const l of lines.slice(stepsAt + 1)) {
      if (/^ {6}\S/.test(l)) expect(l, 'step entries must start with "- "').toMatch(/^ {6}- /);
    }
  });
});
