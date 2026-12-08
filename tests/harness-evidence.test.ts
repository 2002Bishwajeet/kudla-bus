import { expect, test } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { closesIssue, pickShots, projectOf, specPrefix } from '../scripts/harness/evidence.mjs';

test('closesIssue reads the PR body', () => {
  expect(closesIssue('Closes #7\n\n## Summary')).toBe(7);
  expect(closesIssue('no link')).toBeNull();
});

test('projectOf reads the Playwright project from the folder name', () => {
  expect(projectOf('shell-tabs-navigate-android-chromium')).toBe('android-chromium');
  expect(projectOf('shell-tabs-navigate-iphone-webkit-retry1')).toBe('iphone-webkit');
});

test('pickShots keeps passing screenshots of changed specs, one per project', () => {
  const p = specPrefix('e2e/shell.spec.ts');
  const shots = pickShots(
    [
      `${p}settings-android-chromium/settings-light.png`,
      `${p}settings-iphone-webkit/settings-light.png`,
      `${p}broken-android-chromium/x.png`,
      `${p}broken-android-chromium/test-failed-1.png`,
      'other-spec-android-chromium/y.png',
    ],
    ['e2e/shell.spec.ts', 'src/app.tsx'],
  );
  expect(shots.map((s: { name: string }) => s.name).sort()).toEqual(['android-chromium-settings-light.png', 'iphone-webkit-settings-light.png']);
});
