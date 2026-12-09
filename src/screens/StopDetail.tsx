import type { ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopName } from '../names';
import type { Route, Stop } from '../types';
import { RouteList } from './Routes';

interface StopDetailProps {
  stop: Stop;
  routes: Route[];
  data: NetworkData;
  children?: ComponentChildren;
  onMapReady?: () => void;
}

export function StopDetail({ stop, routes, data, children, onMapReady }: StopDetailProps) {
  const name = stopName(stop, getLang());
  return (
    <article>
      <header class="route-head">
        <h2 class="title">{name}</h2>
        <p class="route-meta">{children}</p>
      </header>
      {routes.length > 0 && <RouteList routes={routes} data={data} label={t('nearby.routesAt', { name })} />}
      <ShowMap answer={stopAnswer(stop)} title={name} onReady={onMapReady} />
    </article>
  );
}
