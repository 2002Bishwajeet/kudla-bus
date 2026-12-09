import type { FunctionComponent, VNode } from 'preact';
import { expect, test, vi } from 'vitest';
import type { MapAnswer } from '../src/map/answer';
import { MapStage, type MapStageProps } from '../src/map/MapStage';

const host = vi.hoisted(() => new EventTarget());

vi.mock('../src/map/theme', () => ({ theme: () => 'light', onThemeChange: () => () => {} }));
vi.mock('../src/map/load', () => ({ loadMap: () => new Promise(() => {}) }));
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
  useRef: () => ({ current: host }),
  useEffect: (effect: () => void) => effect(),
}));

test('a map that loses its WebGL context reports the failure, and reports the recovery when the context comes back (#221)', () => {
  const onFail = vi.fn();
  const onRestore = vi.fn();
  const props: MapStageProps = {
    answer: { lines: [], stops: [] } as MapAnswer,
    loc: { status: 'off', request: () => {} },
    follow: false,
    onStale: () => {},
    onStopTap: () => {},
    onFail,
    onRestore,
  };
  const stage = MapStage(props) as VNode<MapStageProps>;
  (stage.type as FunctionComponent<MapStageProps>)(stage.props);

  host.dispatchEvent(new Event('webglcontextlost'));
  expect(onFail).toHaveBeenCalledOnce();
  expect(onRestore).not.toHaveBeenCalled();

  host.dispatchEvent(new Event('webglcontextrestored'));
  expect(onRestore).toHaveBeenCalledOnce();
});
