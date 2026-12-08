const metas = (): HTMLMetaElement[] => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];

/** Keeps the browser bar on the surface colour of the theme chosen in Settings (data-theme). */
export function syncThemeColor(): () => void {
  const root = document.documentElement;
  const defaults = metas().map((m) => m.content);
  const sync = () => {
    const chosen = root.hasAttribute('data-theme');
    const surface = getComputedStyle(root).getPropertyValue('--md-sys-color-surface').trim();
    metas().forEach((m, i) => (m.content = chosen && surface ? surface : defaults[i]));
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
