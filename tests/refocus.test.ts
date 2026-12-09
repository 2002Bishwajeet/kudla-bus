import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRefocus } from '../src/ui/Report';

let refs: { current: unknown }[] = [];
let at = 0;

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useRef: (current: unknown) => (refs[at++] ??= { current }),
  useEffect: (effect: () => void) => effect(),
}));

const body = {};
const focus = vi.fn();
const render = (step: string) => {
  at = 0;
  const el = useRefocus(step);
  el.current ??= { focus } as unknown as HTMLElement;
};

beforeEach(() => {
  refs = [];
  focus.mockClear();
  vi.stubGlobal('document', { body, activeElement: body });
});

describe('useRefocus (#244)', () => {
  it('leaves focus alone on the first render', () => {
    render('choose');
    expect(focus).not.toHaveBeenCalled();
  });

  it('takes focus when the step changes and the focused control went with it', () => {
    render('choose');
    render('here');
    expect(focus).toHaveBeenCalledOnce();
    render('here');
    expect(focus).toHaveBeenCalledOnce();
  });

  it('leaves focus where it is when the step changes and something still has it', () => {
    render('choose');
    vi.stubGlobal('document', { body, activeElement: {} });
    render('other');
    expect(focus).not.toHaveBeenCalled();
  });
});
