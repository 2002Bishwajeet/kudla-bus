import { expect, test, vi } from 'vitest';
import { LazySupport } from '../src/screens/About';
import { LazyPrivacy } from '../src/screens/LazyPrivacy';
import { EmptyState } from '../src/ui/EmptyState';
import { t } from '../src/i18n/t';
import { nodes } from './helpers/vnodes';

const state = vi.hoisted(() => ({ values: [] as unknown[], slot: 0, effects: [] as (() => void)[] }));

vi.mock('../src/screens/Privacy', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('../src/screens/Support', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => {
    const i = state.slot++;
    if (!(i in state.values)) state.values[i] = typeof init === 'function' ? (init as () => T)() : init;
    return [state.values[i], (v: T) => (state.values[i] = v)];
  },
  useEffect: (effect: () => void) => state.effects.push(effect),
}));

async function expectRetryAfterFailure(render: () => unknown) {
  state.values = [];
  const draw = () => {
    state.slot = 0;
    state.effects = [];
    return render();
  };
  draw();
  state.effects.forEach((e) => e());
  await vi.waitFor(() => expect(state.values[0]).toEqual({ status: 'error' }));

  const empty = nodes(draw() as never).find((n) => n.type === EmptyState);
  expect(empty?.props).toMatchObject({ message: t('state.offlineFirst'), action: t('action.retry') });

  (empty!.props.onAction as () => void)();
  expect(state.values[0]).toEqual({ status: 'loading' });
  expect(nodes(draw() as never).some((n) => n.type === EmptyState)).toBe(false);
}

test('a privacy chunk that fails to load offers a retry instead of loading forever (#225)', async () => {
  await expectRetryAfterFailure(() => LazyPrivacy({ wide: false, lang: 'en' }));
});

test('a support chunk that fails to load offers a retry instead of vanishing (#239)', async () => {
  await expectRetryAfterFailure(() => LazySupport({ wide: false, heading: 'h3' }));
});
