import { useEffect, useState } from 'preact/hooks';
import { tripActive } from '../pwa';

type Item = { id: number; message: string; actionLabel: string; onAction: () => void; sticky: boolean };

const DISMISS_MS = 8000;
let queue: Item[] = [];
let nextId = 0;
const listeners = new Set<() => void>();

function setQueue(next: Item[]) {
  queue = next;
  listeners.forEach((l) => l());
}

/** Queues a snackbar. Sticky ones wait for the user, show after timed ones, and stay hidden mid-trip. */
export function showSnackbar(item: Omit<Item, 'id' | 'sticky'> & { sticky?: boolean }): void {
  setQueue([...queue, { sticky: false, ...item, id: nextId++ }]);
}

const dismiss = (id: number) => setQueue(queue.filter((i) => i.id !== id));

/** The app's single snackbar and live region; mounted once in the shell. */
export function SnackbarHost() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  // The shell re-renders on every navigation, so a sticky item hidden mid-trip shows once the trip ends.
  const item = queue.find((i) => !i.sticky) ?? (tripActive() ? undefined : queue[0]);
  const id = item && !item.sticky ? item.id : undefined;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => dismiss(id), DISMISS_MS);
    return () => clearTimeout(timer);
  }, [id]);

  return (
    <div role="status">
      {item && (
        <div class="snackbar">
          <span>{item.message}</span>
          <button
            class="btn-text"
            type="button"
            onClick={() => {
              dismiss(item.id);
              item.onAction();
            }}
          >
            {item.actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
