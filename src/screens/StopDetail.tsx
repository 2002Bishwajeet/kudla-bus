import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { href } from '../router';
import type { Route, Stop } from '../types';
import { RouteList } from './Routes';
import { stopName } from './SearchView';

export function StopDetail({ stop, routes, data }: { stop: Stop; routes: Route[]; data: NetworkData }) {
  const name = stopName(stop, getLang());
  return (
    <article>
      <header class="route-head">
        <h2 class="title">{name}</h2>
        <p class="route-meta">
          <a class="btn" href={href({ name: 'plan', params: { from: { kind: 'stop', id: stop.id } } })}>
            {t('nearby.planFrom')}
          </a>
        </p>
      </header>
      {routes.length > 0 && <RouteList routes={routes} data={data} label={t('nearby.routesAt', { name })} />}
    </article>
  );
}
