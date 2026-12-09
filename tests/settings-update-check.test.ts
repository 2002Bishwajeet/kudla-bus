import { expect, test, vi } from 'vitest';
import { t } from '../src/i18n/t';
import { checkStatus } from '../src/screens/Settings';

vi.mock('../src/i18n/update.json', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

test('a check whose strings fail to load asks the rider to try again, in words (#243)', async () => {
  const checking = vi.fn();
  const status = await checkStatus(checking);
  expect(checking).not.toHaveBeenCalled();
  expect(t(status)).toBe('Try again');
});
