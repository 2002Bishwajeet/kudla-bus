import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import type { NetworkData } from '../data';
import { frequency, upcoming } from '../departures';
import { fareText } from '../fares';
import { getLang, t } from '../i18n/t';
import { routeAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopLabel } from '../names';
import { href } from '../router';
import { recents } from '../storage';
import type { Departures } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { OperatorBadge } from '../ui/OperatorBadge';
import { shownRide, useOnline, WrongBus } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';
import { RouteStops } from './RouteStops';

function byStop(departures: Departures[]): Departures[][] {
  const groups = new Map<string, Departures[]>();
  for (const d of departures) groups.set(d.fromStopId, (groups.get(d.fromStopId) || []).concat(d));
  return Array.from(groups.values());
}

export function RouteDetail({ id, data, children }: { id: string; data: NetworkData; children?: ComponentChildren }) {
  const route = data.routeById.get(id);
  const online = useOnline();

  useEffect(() => {
    if (route) recents.add({ kind: 'route', id: route.id, label: route.number });
  }, [route]);

  if (!route) {
    return (
      <div class="page">
        <EmptyState message={t('route.notFound')} action={t('route.all')} href={href({ name: 'routes', params: {} })} />
      </div>
    );
  }

  const lang = getLang();
  const name = (stopId: string) => stopLabel(data, stopId, lang);
  const now = new Date();
  const departures = byStop(route.departures || []).flatMap((group) => {
    const next = upcoming(group, now);
    return next ? [{ from: group[0].fromStopId, ...next }] : [];
  });
  const fare = fareText(data.network.fares, route.operator);
  const often = frequency(route);

  return (
    <article class="route-detail">
      <header class="route-head">
        {children}
        <h2 class="title">
          {name(route.from)} → {name(route.to)}
        </h2>
        <p class="route-meta">
          <OperatorBadge operator={route.operator} />
          {route.numberConfidence === 'old' && <span>{t('numberChanged')}</span>}
        </p>
        <ShowMap
          answer={routeAnswer(data, route)}
          title={
            <>
              <RoutePlate number={route.number} /> {name(route.from)} → {name(route.to)}
            </>
          }
        />
      </header>

      <dl class="card facts">
        {often && (
          <div>
            <dt>{t('route.frequency')}</dt>
            <dd>{often}</dd>
          </div>
        )}
        {departures.length > 0 && (
          <div>
            <dt>{t('route.departures')}</dt>
            {departures.map((d) => (
              <dd key={d.from}>
                <span class="facts-note">{t('route.from', { stop: name(d.from) })}</span>
                {d.next}
                {d.stale && <span class="facts-note">{t('mayHaveChanged')}</span>}
              </dd>
            ))}
          </div>
        )}
        {fare && (
          <div>
            <dt>{t('route.fare')}</dt>
            <dd>
              {fare.fare}
              {fare.student && <span class="facts-note">{fare.student}</span>}
            </dd>
          </div>
        )}
      </dl>

      <RouteStops key={route.id} route={route} data={data} name={name} online={online} />

      <WrongBus report={{ shown: [shownRide(data, route.number, route.stopIds)], version: data.network.version }} />
    </article>
  );
}
