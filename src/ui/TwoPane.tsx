import { createContext, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export function useMedia(media: string): boolean {
  const [query] = useState(() => matchMedia(media));
  const [matches, setMatches] = useState(query.matches);
  useEffect(() => {
    const on = () => setMatches(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return matches;
}

export const useWide = () => useMedia('(min-width: 1024px)');

export const InDetailPane = createContext(false);

interface TwoPaneProps {
  title: string;
  list: ComponentChildren;
  detail?: ComponentChildren;
  selected?: string;
  empty: string;
}

export function TwoPane({ title, list, detail, selected, empty }: TwoPaneProps) {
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
        <h1 class="title page-title">{title}</h1>
        {list}
      </div>
      <div class="pane pane-detail" ref={detailPane} onKeyDown={onKeyDown}>
        <InDetailPane.Provider value>{detail || <p class="pane-empty">{empty}</p>}</InDetailPane.Provider>
      </div>
    </div>
  );
}
