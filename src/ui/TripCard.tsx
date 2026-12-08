import { Fragment } from 'preact';
import type { NetworkData } from '../data';
import { mayHaveChanged, nextDepartures } from '../departures';
import { fareText } from '../fares';
import { distance, minutes, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { href } from '../router';
import type { Leg, TripOption } from '../routing/plan';
import { labelOf } from '../screens/SearchView';
import type { Route } from '../types';

type Ride = Extract<Leg, { kind: 'ride' }>;

/** One row of the ride strip. A walk without a stopId ends at the destination. */
export type Step =
  | { kind: 'walk'; stopId?: string; metres: number }
  | { kind: 'board'; stopId: string; routeId: string }
  | { kind: 'change' | 'alight'; stopId: string; stops: number };

export function steps(option: TripOption): Step[] {
  const lastRide = option.legs.map((l) => l.kind).lastIndexOf('ride');
  return option.legs.flatMap((l, i): Step[] =>
    l.kind === 'walk'
      ? [{ kind: 'walk', stopId: l.toStop, metres: l.metres }]
      : [
          { kind: 'board', stopId: l.boardStopId, routeId: l.routeId },
          { kind: i === lastRide ? 'alight' : 'change', stopId: l.alightStopId, stops: l.stops },
        ],
  );
}

export const aboutMinutes = (scoreMin: number): number => Math.max(5, Math.round(scoreMin / 5) * 5);

const num = (n: number) => new Intl.NumberFormat(getLang()).format(n);

export function timing(route: Route, stopId: string, now: Date): string {
  const at = (route.departures || []).filter((d) => d.fromStopId === stopId);
  const times = nextDepartures(at, now);
  if (!times.length) return route.headwayMin ? t('everyMin', { min: num(route.headwayMin) }) : route.headwayText;
  const next = t('nextTimes', { times: times.join(', ') });
  return at.some((d) => mayHaveChanged(d.checked, now)) ? `${next} · ${t('mayHaveChanged')}` : next;
}

const withBoldParts = (key: string, parts: Record<string, string>) =>
  t(key)
    .split(/\{(\w+)\}/)
    .map((s, i) => (i % 2 ? <strong key={s}>{parts[s]}</strong> : s));

const rideKey = (r: Ride) => `${r.routeId}@${r.boardStopId}`;

export function TripCard({ option, data, toName }: { option: TripOption; data: NetworkData; toName: string }) {
  const lang = getLang();
  const now = new Date();
  const stop = (id: string) => labelOf(data, 'stop', id, lang) || id;
  const routeOf = (id: string) => data.routeById.get(id)!;
  const rides = option.legs.filter((l): l is Ride => l.kind === 'ride');
  const meta = [t(`plan.changes.${option.changes}`)];
  if (option.walkMetres > 0) meta.push(t('plan.walking', { distance: distance(option.walkMetres, lang) }));

  const row = (s: Step) => {
    if (s.kind === 'walk') {
      const min = walkMinutes(s.metres);
      const away = distance(s.metres, lang);
      const line = withBoldParts('plan.walkTo', { stop: s.stopId ? stop(s.stopId) : toName });
      return [line, min ? `${away} · ${minutes(min, lang)}` : away] as const;
    }
    if (s.kind === 'board') {
      const route = routeOf(s.routeId);
      return [withBoldParts('plan.board', { route: route.number, stop: stop(s.stopId) }), timing(route, s.stopId, now)] as const;
    }
    const line = withBoldParts(s.kind === 'change' ? 'plan.changeAt' : 'plan.getOff', { stop: stop(s.stopId) });
    return [line, s.stops === 1 ? t('plan.stop') : t('plan.stops', { n: num(s.stops) })] as const;
  };

  const fares = rides.flatMap((r) => {
    const route = routeOf(r.routeId);
    const fare = fareText(data.network.fares, route.operator, r.stops);
    return fare ? [{ key: rideKey(r), label: rides.length > 1 ? route.number : t('route.fare'), ...fare }] : [];
  });

  return (
    <article class="card">
      <div class="trip-head">
        <p class="trip-routes">
          {rides.map((r, i) => (
            <Fragment key={rideKey(r)}>
              {i > 0 && <span>{t('plan.then')}</span>}
              <a class="chip route-chip" href={href({ name: 'route', params: { id: r.routeId } })}>
                {routeOf(r.routeId).number}
              </a>
            </Fragment>
          ))}
        </p>
        <div class="trip-time">
          <h3 class="title-medium">{t('aboutMin', { min: num(aboutMinutes(option.scoreMin)) })}</h3>
          <p class="trip-meta">{meta.join(' · ')}</p>
        </div>
      </div>
      <ol class="ride-strip">
        {steps(option).map((s) => {
          const [text, detail] = row(s);
          return (
            <li class={`ride-${s.kind}`} key={s.kind + (s.stopId || '')}>
              <span class="ride-text">{text}</span>
              <span class="ride-detail">{detail}</span>
            </li>
          );
        })}
      </ol>
      {fares.length > 0 && (
        <ul class="trip-fares">
          {fares.map((f) => (
            <li key={f.key}>
              <strong>{f.label}</strong> {f.fare}
              {f.student && <span class="trip-student">{f.student}</span>}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
