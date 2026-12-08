/** Collapses the credits once: after `ms`, or at the first move if that comes sooner, so a later reopen stays open. */
export function collapseOnce(collapse: () => void, ms: number, onMove: (cb: () => void) => () => void): void {
  const once = () => {
    clearTimeout(timer);
    stopWatching();
    collapse();
  };
  const timer = setTimeout(once, ms);
  const stopWatching = onMove(once);
}
