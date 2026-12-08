import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { mayHaveChanged, nextDepartures } from '../departures';
import { fareText } from '../fares';
import { getLang, t } from '../i18n/t';
import { routeAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { reportMailto, reportIssueHref } from '../report';
import { href } from '../router';
import { recents } from '../storage';
import type { Departures } from '../types';
import { MapsIconLink } from '../ui/MapsLink';
import { RoutePlate } from '../ui/RoutePlate';
import { OperatorBadge } from './Routes';
import { labelOf } from './SearchView';

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener('online', on);
    addEventListener('offline', on);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', on);
    };
  }, []);
  return online;
}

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
        <div class="card empty">
          <p>{t('route.notFound')}</p>
          <a class="btn" href={href({ name: 'routes', params: {} })}>
            {t('route.all')}
          </a>
        </div>
      </div>
    );
  }

  const lang = getLang();
  const name = (stopId: string) => labelOf(data, 'stop', stopId, lang) || stopId;
  const num = new Intl.NumberFormat(lang);
  const now = new Date();
  const departures = byStop(route.departures || [])
    .map((group) => ({
      from: group[0].fromStopId,
      times: nextDepartures(group, now),
      stale: group.some((d) => mayHaveChanged(d.checked, now)),
    }))
    .filter((d) => d.times.length);
  const fare = fareText(data.network.fares, route.operator);
  const report = { route: route.number, version: data.network.version };

  return (
    <article class="route-detail">
      <header class="route-head">
        {children}
        <h2 class="title">
          {name(route.from)} → {name(route.to)}
        </h2>
        <p class="route-meta">
          <OperatorBadge operator={route.operator} />
          {route.oldNumber && route.oldNumber !== route.number && (
            <span>{t('route.formerly', { number: route.oldNumber })}</span>
          )}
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
        <div>
          <dt>{t('route.frequency')}</dt>
          <dd>{route.headwayMin ? t('everyMin', { min: num.format(route.headwayMin) }) : route.headwayText}</dd>
        </div>
        {departures.length > 0 && (
          <div>
            <dt>{t('route.departures')}</dt>
            {departures.map((d) => (
              <dd key={d.from}>
                <span class="facts-note">{t('route.from', { stop: name(d.from) })}</span>
                {t('nextTimes', { times: d.times.join(', ') })}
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

      <h2 class="list-header" id="route-stops">
        {t('route.stops')}
      </h2>
      <ol class="list stops" aria-labelledby="route-stops">
        {route.stopIds.map((stopId, i) => (
          <li key={`${i}-${stopId}`}>
            <a
              class="list-item"
              href={href({ name: 'plan', params: { to: { kind: 'stop', id: stopId } } })}
              aria-label={t('route.planTo', { stop: name(stopId) })}
            >
              {name(stopId)}
            </a>
            <MapsIconLink stop={data.stopById.get(stopId)} name={name(stopId)} />
          </li>
        ))}
      </ol>

      <div class="report">
        {online ? (
          <>
            <a class="btn-text" href={reportIssueHref(report)} target="_blank" rel="noopener">
              {t('report')}
            </a>
            <a class="btn-text" href={reportMailto(report)}>
              {t('report.email')}
            </a>
          </>
        ) : (
          <>
            <button class="btn-text" type="button" disabled aria-describedby="report-offline">
              {t('report')}
            </button>
            <p id="report-offline" class="list-note">
              {t('report.offline')}
            </p>
          </>
        )}
      </div>
    </article>
  );
}
