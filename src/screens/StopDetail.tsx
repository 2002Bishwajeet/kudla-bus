import type { ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { stopName } from '../names';
import type { Route, Stop } from '../types';
import { FixStopButton } from '../ui/FixStopButton';
import { LocationOn } from '../ui/icons';
import { RouteList } from './Routes';

interface StopDetailProps {
  stop: Stop;
  routes: Route[];
  data: NetworkData;
  map: ComponentChildren;
  children?: ComponentChildren;
}

export function StopDetail({ stop, routes, data, map, children }: StopDetailProps) {
  const name = stopName(stop, getLang());
  return (
    <article>
      <header class="route-head">
        <h2 class="title">{name}</h2>
        <p class="route-meta">{children}</p>
      </header>
      {routes.length > 0 && <RouteList routes={routes} data={data} label={t('nearby.routesAt', { name })} />}
      {map}
      <div class="report">
        <FixStopButton stop={stop} data={data} class="btn-text">
          <LocationOn />
          {t('fix.row')}
        </FixStopButton>
      </div>
    </article>
  );
}
