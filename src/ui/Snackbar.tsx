import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { tripActive } from '../pwa';

type Item = { id: number; message: string; actionLabel?: string; onAction?: () => void; sticky: boolean };

const DISMISS_MS = 8000;
let queue: Item[] = [];
let nextId = 0;
const listeners = new Set<() => void>();

function setQueue(next: Item[]) {
  queue = next;
  listeners.forEach((l) => l());
}

export const pickItem = (items: Item[], trip: boolean): Item | undefined =>
  items.find((i) => !i.sticky) ?? (trip ? undefined : items[0]);

export function markSnackbar(el: { toggleAttribute(name: string, force: boolean): boolean }, visible: boolean): void {
  el.toggleAttribute('data-snackbar', visible);
}

/** Queues a snackbar. Sticky ones wait for the user, show after timed ones, and stay hidden mid-trip. */
export function showSnackbar(item: Omit<Item, 'id' | 'sticky'> & { sticky?: boolean }): void {
  setQueue([...queue, { sticky: false, ...item, id: nextId++ }]);
}

export const dismiss = (id: number) => setQueue(queue.filter((i) => i.id !== id));

export const queued = (): Item[] => queue;

export function activate(item: Item): void {
  dismiss(item.id);
  item.onAction?.();
}

export function autoDismiss(id: number): () => void {
  const timer = setTimeout(() => dismiss(id), DISMISS_MS);
  return () => clearTimeout(timer);
}

/** The app's single snackbar and live region; mounted once in the shell. */
export function SnackbarHost() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const item = pickItem(queue, tripActive());
  const id = item && !item.sticky ? item.id : undefined;
  useEffect(() => {
    if (id === undefined) return;
    return autoDismiss(id);
  }, [id]);

  const visible = item !== undefined;
  useEffect(() => {
    markSnackbar(document.body, visible);
    return () => markSnackbar(document.body, false);
  }, [visible]);

  return (
    <div role="status">
      {item && (
        <div class="snackbar">
          <span>{t(item.message)}</span>
          {item.actionLabel && (
            <button class="btn-text" type="button" onClick={() => activate(item)}>
              {t(item.actionLabel)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
