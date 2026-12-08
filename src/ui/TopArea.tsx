import type { ComponentChildren } from 'preact';

export interface TopBar {
  start?: ComponentChildren;
  title: ComponentChildren;
  end?: ComponentChildren;
}

/** The yellow field: the app bar (back, title, one action), then the search field and chips when given. */
export function TopArea({ start, title, end, children }: TopBar & { children?: ComponentChildren }) {
  return (
    <>
      <header class="top-area">
        {start}
        <h1 class="top-title">{title}</h1>
        {end}
      </header>
      {children && (
        <div class="top-field" role="search">
          {children}
        </div>
      )}
    </>
  );
}
