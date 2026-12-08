import { Fragment, type ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { mayHaveChanged, nextDepartures } from '../departures';
import { fareText } from '../fares';
import { distance, minutes, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { tripAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { href } from '../router';
import type { TripOption } from '../routing/plan';
import { labelOf, stopName } from '../screens/SearchView';
import { rides, type Ride } from '../trip';
import type { Route, Stop } from '../types';
import { DirectionsWalk } from './icons';
import { MapsLink } from './MapsLink';
import { shownRide, WrongBus } from './Report';
import { RideStop, RideStrip } from './RideStrip';
import { RoutePlate } from './RoutePlate';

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

const STOP_KIND = { walk: 'walk', board: undefined, change: 'off', alight: 'off' } as const;

export const aboutMinutes = (scoreMin: number): number => Math.max(5, Math.round(scoreMin / 5) * 5);

const num = (n: number) => new Intl.NumberFormat(getLang()).format(n);

const aboutText = (option: TripOption) => t('aboutMin', { min: num(aboutMinutes(option.scoreMin)) });

export const tripName = (option: TripOption, data: NetworkData): string =>
  [
    rides(option)
      .map((r) => t('route.plate', { number: data.routeById.get(r.routeId)!.number }))
      .join(` ${t('plan.then')} `),
    aboutText(option),
    t(`plan.changes.${option.changes}`),
  ].join(', ');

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

interface Select {
  href: string;
  current: boolean;
}

const selectable = (text: string, label: string, select?: Select) =>
  select ? (
    <a class="card-link" href={select.href} aria-label={label} aria-current={select.current ? 'true' : undefined}>
      {text}
    </a>
  ) : (
    text
  );

export const stopLabel = (data: NetworkData, id: string): string => labelOf(data, 'stop', id, getLang()) || id;
export const routeNumber = (data: NetworkData, r: Ride): string => data.routeById.get(r.routeId)!.number;

/** The trip's buses in order; `linked` plates open their route. */
export function RidePlates({ data, rides, linked }: { data: NetworkData; rides: Ride[]; linked?: boolean }) {
  return (
    <p class="trip-routes">
      {rides.map((r, i) => {
        const plate = <RoutePlate number={routeNumber(data, r)} size="large" />;
        return (
          <Fragment key={rideKey(r)}>
            {i > 0 && <span class="plate-more">{t('plan.then')}</span>}
            {linked ? (
              <a class="plate-link" href={href({ name: 'route', params: { id: r.routeId } })}>
                {plate}
              </a>
            ) : (
              plate
            )}
          </Fragment>
        );
      })}
    </p>
  );
}

interface TripCardProps {
  option: TripOption;
  data: NetworkData;
  fromName: string;
  toName: string;
  select?: Select;
  children?: ComponentChildren;
}

export function TripCard({ option, data, fromName, toName, select, children }: TripCardProps) {
  const lang = getLang();
  const now = new Date();
  const stop = (id: string) => stopLabel(data, id);
  const routeOf = (id: string) => data.routeById.get(id)!;
  const tripRides = rides(option);
  const meta = [t(`plan.changes.${option.changes}`)];
  if (option.walkMetres > 0) meta.push(t('plan.walking', { distance: distance(option.walkMetres, lang) }));

  const row = (s: Step) => {
    if (s.kind === 'walk') {
      const min = walkMinutes(s.metres);
      const away = distance(s.metres, lang);
      const name = s.stopId ? stop(s.stopId) : toName;
      const line = (
        <>
          {withBoldParts('plan.walkTo', { stop: name })}
          {s.stopId && <MapsLink mode="directions" stop={data.stopById.get(s.stopId)} name={name} />}
        </>
      );
      return [line, min ? `${away} · ${minutes(min, lang)}` : away] as const;
    }
    if (s.kind === 'board') {
      const route = routeOf(s.routeId);
      return [withBoldParts('plan.board', { stop: stop(s.stopId) }), timing(route, s.stopId, now)] as const;
    }
    const line = withBoldParts(s.kind === 'change' ? 'plan.changeAt' : 'plan.getOff', { stop: stop(s.stopId) });
    return [line, s.stops === 1 ? t('plan.stop') : t('plan.stops', { n: num(s.stops) })] as const;
  };

  const fares = tripRides.flatMap((r) => {
    const route = routeOf(r.routeId);
    const fare = fareText(data.network.fares, route.operator, r.stops);
    const label = tripRides.length > 1 ? <RoutePlate number={route.number} /> : <strong>{t('route.fare')}</strong>;
    return fare ? [{ key: rideKey(r), label, ...fare }] : [];
  });

  const about = aboutText(option);
  const head = (
    <div class="trip-head">
      <RidePlates data={data} rides={tripRides} linked={!select} />
      <div class="trip-time">
        <h3 class="card-title">{selectable(about, tripName(option, data), select)}</h3>
        <p class="card-meta">{meta.join(' · ')}</p>
      </div>
    </div>
  );
  if (select) return <article class="card">{head}</article>;

  return (
    <article class="card">
      {head}
      <RideStrip>
        {steps(option).map((s) => {
          const [text, detail] = row(s);
          return (
            <RideStop key={s.kind + (s.stopId || '')} kind={STOP_KIND[s.kind]} aside={detail}>
              {text}
            </RideStop>
          );
        })}
      </RideStrip>
      {fares.length > 0 && (
        <ul class="trip-fares">
          {fares.map((f) => (
            <li key={f.key}>
              {f.label} {f.fare}
              {f.student && <span class="card-meta trip-student">{f.student}</span>}
            </li>
          ))}
        </ul>
      )}
      <ShowMap
        answer={tripAnswer(data, option)}
        title={
          <>
            {tripRides.map((r) => (
              <RoutePlate key={rideKey(r)} number={routeNumber(data, r)} />
            ))}
            → {toName}
          </>
        }
      />
      {children}
      <WrongBus
        report={{
          shown: tripRides.map((r) => shownRide(data, routeOf(r.routeId).number, r.stopIds)),
          trip: { from: fromName, to: toName },
          version: data.network.version,
        }}
      />
    </article>
  );
}

interface WalkCardProps {
  metres: number;
  from?: Stop;
  to: Stop;
  select?: Select;
  children?: ComponentChildren;
}

export function WalkCard({ metres, from, to, select, children }: WalkCardProps) {
  const lang = getLang();
  const time = minutes(walkMinutes(metres), lang);
  const name = stopName(to, lang);
  const head = (
    <div class="trip-head">
      <p class="trip-routes card-title">
        <DirectionsWalk />
        {t('plan.walk')}
      </p>
      <div class="trip-time">
        <h3 class="card-title">{selectable(time, `${t('plan.walk')}, ${time}`, select)}</h3>
        <p class="card-meta">{distance(metres, lang)}</p>
      </div>
    </div>
  );
  if (select) return <article class="card">{head}</article>;

  return (
    <article class="card">
      {head}
      <RideStrip>
        <RideStop kind="walk">{withBoldParts('plan.walkTo', { stop: name })}</RideStop>
      </RideStrip>
      <ShowMap answer={{ lines: [], stops: from ? [from, to] : [to] }} title={t('plan.walkTo', { stop: name })} />
      {children}
    </article>
  );
}
