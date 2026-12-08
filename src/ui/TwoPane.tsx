import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

/** True at the desktop breakpoint of components.css, where a detail opens beside its list instead of as a screen. */
export function useWide(): boolean {
  const [query] = useState(() => matchMedia('(min-width: 1024px)'));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const on = () => setWide(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return wide;
}

interface TwoPaneProps {
  list: ComponentChildren;
  detail?: ComponentChildren;
  selected?: string;
  empty: string;
}

/** List beside detail. Choosing an item moves focus to the detail heading; Escape returns to the item. */
export function TwoPane({ list, detail, selected, empty }: TwoPaneProps) {
  const listPane = useRef<HTMLDivElement>(null);
  const detailPane = useRef<HTMLDivElement>(null);
  const shown = useRef(selected);

  useEffect(() => {
    if (selected === shown.current) return;
    shown.current = selected;
    const heading = detailPane.current!.querySelector<HTMLElement>('h2, h3');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [selected]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') listPane.current!.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
  };

  return (
    <div class="two-pane">
      <div class="pane pane-list" ref={listPane}>
        {list}
      </div>
      <div class="pane pane-detail" ref={detailPane} onKeyDown={onKeyDown}>
        {detail || <p class="pane-empty">{empty}</p>}
      </div>
    </div>
  );
}
