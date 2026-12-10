import type { ComponentChildren } from 'preact';
import { useContext, useEffect } from 'preact/hooks';
import type { NetworkData } from '../data';
import { frequency, upcoming } from '../departures';
import { fareText } from '../fares';
import { getLang, t } from '../i18n/t';
import { routeAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopLabel } from '../names';
import { isUnconfirmed } from '../route-labels';
import { href } from '../router';
import { recents } from '../storage';
import type { Departures } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { OperatorBadge } from '../ui/OperatorBadge';
import { NoLongerRuns, WrongBus } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';
import { InDetailPane, useMedia } from '../ui/TwoPane';
import { RouteStops } from './RouteStops';

function byStop(departures: Departures[]): Departures[][] {
  const groups = new Map<string, Departures[]>();
  for (const d of departures) groups.set(d.fromStopId, (groups.get(d.fromStopId) || []).concat(d));
  return Array.from(groups.values());
}

export function RouteDetail({ id, data, children }: { id: string; data: NetworkData; children?: ComponentChildren }) {
  const route = data.routeById.get(id);
  const inPane = useContext(InDetailPane);
  const ultrawide = useMedia('(min-width: 1600px)');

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
  const mapBeside = inPane && ultrawide;
  const unconfirmed = isUnconfirmed(route);
  const report = (
    <WrongBus
      report={{ route: route.id, routes: [route.number], version: data.network.version }}
      beside={<NoLongerRuns route={route.id} number={route.number} />}
    />
  );
  const map = (
    <ShowMap
      outlined
      answer={routeAnswer(data, route)}
      title={
        <>
          <RoutePlate number={route.number} /> {name(route.from)} → {name(route.to)}
        </>
      }
    />
  );

  return (
    <article class="route-detail">
      <header class="route-head">
        {children}
        <h2 class="title">
          {name(route.from)} → {name(route.to)}
        </h2>
        {unconfirmed && (
          <div class="banner">
            <p>{t('route.unconfirmed')}</p>
            {report}
          </div>
        )}
        <div class="route-meta">
          <OperatorBadge operator={route.operator} />
          {often && <span>{often}</span>}
          {fare && <span>{fare.student ? `${fare.fare} · ${fare.student}` : fare.fare}</span>}
          {route.source === 'blog' && <span>{t('route.fromBlog')}</span>}
          {!mapBeside && map}
        </div>
      </header>

      {departures.length > 0 && (
        <ul class="card departures">
          {departures.map((d) => (
            <li key={d.from}>
              {t('route.nextFrom', { stop: name(d.from), times: d.times })}
              {d.stale && <span class="card-meta">{t('mayHaveChanged')}</span>}
            </li>
          ))}
        </ul>
      )}

      <RouteStops key={route.id} route={route} data={data} name={name} />

      {!unconfirmed && report}
      {mapBeside && map}
    </article>
  );
}
