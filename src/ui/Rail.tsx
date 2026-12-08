import type { ComponentChildren } from 'preact';
import { t } from '../i18n/t';
import { DirectionsBus, NearMe, Route, Settings } from './icons';
import { TopArea, type TopBar } from './TopArea';

const TABS = [
  { name: 'nearby', label: 'nav.nearby', Icon: NearMe },
  { name: 'plan', label: 'nav.plan', Icon: Route },
  { name: 'routes', label: 'nav.routes', Icon: DirectionsBus },
];
const SETTINGS = { name: 'settings', label: 'nav.settings', Icon: Settings };

export function NavBar({ tab, wide }: { tab: string; wide: boolean }) {
  return (
    <nav class="nav-bar">
      {(wide ? [...TABS, SETTINGS] : TABS).map(({ name, label, Icon }) => (
        <a class="nav-item" key={name} href={`#/${name}`} aria-current={tab === name ? 'page' : undefined}>
          <span class="nav-indicator">
            <Icon />
          </span>
          <span class="nav-label">{t(label)}</span>
        </a>
      ))}
    </nav>
  );
}

export function Rail({ nav, children, ...top }: TopBar & { nav?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="rail">
      <TopArea {...top}>{children}</TopArea>
      {nav}
    </div>
  );
}
