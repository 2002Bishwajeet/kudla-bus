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

export interface RailProps extends TopBar {
  tab: string;
  wide: boolean;
}

export function Rail({ tab, wide, children, ...top }: RailProps & { children?: ComponentChildren }) {
  return (
    <div class="rail">
      <TopArea {...top}>{children}</TopArea>
      <nav class="nav-bar">
        {(wide ? [...TABS, SETTINGS] : TABS).map(({ name, label, Icon }) => (
          <a class="nav-item" key={name} href={`#/${name}`} aria-current={tab === name ? 'page' : undefined}>
            <span class="nav-indicator">
              <Icon />
            </span>
            {t(label)}
          </a>
        ))}
      </nav>
    </div>
  );
}
