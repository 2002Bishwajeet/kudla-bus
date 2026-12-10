import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useModal } from '../src/ui/BottomSheet';

const cleanups: (() => void)[] = [];

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => (() => void) | void) => {
    queueMicrotask(() => {
      const cleanup = effect();
      if (cleanup) cleanups.push(cleanup);
    });
  },
}));

const calls: string[] = [];
const opener = { focus: () => calls.push('opener.focus') };
const title = { focus: (options?: FocusOptions) => calls.push(`title.focus ${JSON.stringify(options)}`) };
const dialog = {
  showModal: () => calls.push('showModal'),
  close: () => calls.push('close'),
  querySelector: (selector: string) => (selector === '.sheet-title' ? title : null),
};

async function mount() {
  const ref = useModal();
  ref.current = dialog as unknown as HTMLDialogElement;
  await Promise.resolve();
}

beforeEach(() => {
  calls.length = 0;
  cleanups.length = 0;
  vi.stubGlobal('document', { activeElement: opener });
});
afterEach(() => vi.unstubAllGlobals());

describe('useModal (#287)', () => {
  it('opens the dialog with focus on its title, not its first button, and without scrolling to it', async () => {
    await mount();
    expect(calls).toEqual(['showModal', 'title.focus {"preventScroll":true}']);
  });

  it('closes the dialog and gives focus back to what opened it', async () => {
    await mount();
    calls.length = 0;
    cleanups.forEach((cleanup) => cleanup());
    expect(calls).toEqual(['close', 'opener.focus']);
  });
});
