const darkQuery = () => matchMedia('(prefers-color-scheme: dark)');

export const theme = () => document.documentElement.getAttribute('data-theme') || (darkQuery().matches ? 'dark' : 'light');

/** Calls back when the chosen theme or the system colour scheme changes; returns the unsubscribe. */
export function onThemeChange(cb: () => void): () => void {
  const query = darkQuery();
  const observer = new MutationObserver(cb);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  query.addEventListener('change', cb);
  return () => {
    observer.disconnect();
    query.removeEventListener('change', cb);
  };
}
