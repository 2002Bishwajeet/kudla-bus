import type { ComponentChildren } from 'preact';
import { t } from '../i18n/t';

export interface TopBar {
  start?: ComponentChildren;
  title: ComponentChildren;
  end?: ComponentChildren;
}

export function TopArea({ start, title, end, children }: TopBar & { children?: ComponentChildren }) {
  return (
    <>
      <header class={children ? 'top-area' : 'top-area top-area-edge'}>
        {start}
        <h1 class="top-title">{title}</h1>
        {end}
      </header>
      {children && (
        <div class="top-field" role="search" aria-label={t('search.hint')}>
          {children}
        </div>
      )}
    </>
  );
}
