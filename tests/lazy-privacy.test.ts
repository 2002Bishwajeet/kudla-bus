import { expect, test, vi } from 'vitest';
import { LazyPrivacy } from '../src/screens/LazyPrivacy';
import { EmptyState } from '../src/ui/EmptyState';
import { t } from '../src/i18n/t';
import { nodes } from './helpers/vnodes';

const state = vi.hoisted(() => ({ values: [] as unknown[], slot: 0, effects: [] as (() => void)[] }));

vi.mock('../src/screens/Privacy', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T) => {
    const i = state.slot++;
    if (!(i in state.values)) state.values[i] = init;
    return [state.values[i], (v: T) => (state.values[i] = v)];
  },
  useEffect: (effect: () => void) => state.effects.push(effect),
}));

const render = () => {
  state.slot = 0;
  state.effects = [];
  return LazyPrivacy({ wide: false, lang: 'en' });
};

test('a privacy chunk that fails to load offers a retry instead of loading forever (#225)', async () => {
  render();
  state.effects.forEach((e) => e());
  await vi.waitFor(() => expect(state.values[1]).toBe(true));

  const empty = nodes(render()).find((n) => n.type === EmptyState);
  expect(empty?.props).toMatchObject({ message: t('state.offlineFirst'), action: t('action.retry') });

  (empty!.props.onAction as () => void)();
  expect(state.values[1]).toBe(false);
  expect(nodes(render()).some((n) => n.type === EmptyState)).toBe(false);
});
