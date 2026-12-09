import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { applyUpdate, tripActive } from '../pwa';

type Item = {
  id: number;
  message: string;
  vars?: Record<string, string>;
  actionLabel?: string;
  onAction?: () => void;
  sticky: boolean;
  /** Draws a check mark first, for a report sent or queued. */
  done?: boolean;
};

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

export function showSnackbar(item: Omit<Item, 'id' | 'sticky'> & { sticky?: boolean }): void {
  if (queue.some((i) => i.message === item.message)) return;
  setQueue([...queue, { sticky: false, ...item, id: nextId++ }]);
}

export const showUpdateSnackbar = (): void =>
  showSnackbar({ message: 'pwa.updated', actionLabel: 'action.reload', onAction: applyUpdate, sticky: true })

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

export function SnackbarHost() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    addEventListener('storage', l);
    return () => {
      listeners.delete(l);
      removeEventListener('storage', l);
    };
  }, []);

  const item = pickItem(queue, tripActive());
  const id = item && !item.sticky ? item.id : undefined;
  useEffect(() => {
    if (id === undefined) return;
    return autoDismiss(id);
  }, [id]);

  const visible = item !== undefined;
  useEffect(() => {
    document.body.toggleAttribute('data-snackbar', visible);
    return () => document.body.removeAttribute('data-snackbar');
  }, [visible]);

  return (
    <div role="status">
      {item && (
        <div class="snackbar">
          {item.done && (
            <svg class="check" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5 12 5 5 9-10" pathLength={1} />
            </svg>
          )}
          <span>{t(item.message, item.vars)}</span>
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
