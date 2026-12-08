import type { ComponentChildren } from 'preact';

export interface TopBar {
  start?: ComponentChildren;
  title: ComponentChildren;
  end?: ComponentChildren;
}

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
