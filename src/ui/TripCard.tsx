import { Fragment, type ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { timing } from '../departures';
import { boardsAtPoint, headsign, rideHeading } from '../direction';
import { fareText } from '../fares';
import { distance, minutes, number, stopDistance, walkMinutes } from '../format';
import { getLang, t, type Lang } from '../i18n/t';
import { stopAnswer, tripAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopLabel, stopName } from '../names';
import { href } from '../router';
import { placed, rideEnds } from '../routing/boarding';
import type { TripOption } from '../routing/plan';
import { rides, type Ride } from '../trip';
import type { Stop } from '../types';
import { ApproxMark } from './ApproxMark';
import { DirectionsWalk } from './icons';
import { MapsLink } from './MapsLink';
import { WrongBus } from './Report';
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

const aboutText = (option: TripOption, lang: Lang) => t('aboutMin', { min: number(aboutMinutes(option.scoreMin), lang) });

export const tripName = (option: TripOption, data: NetworkData, lang: Lang): string =>
  [
    rides(option)
      .map((r) => t('route.plate', { number: routeNumber(data, r) }))
      .join(` ${t('plan.then')} `),
    aboutText(option, lang),
    t(`plan.changes.${option.changes}`),
  ].join(', ');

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

/** Which way the ride's bus goes from where you board it, and which side of the road to wait on. */
export function BoardDirection({ data, ride }: { data: NetworkData; ride: Ride }) {
  const route = data.routeById.get(ride.routeId)!;
  const heading = rideHeading(route, ride);
  if (!heading) return null;
  const lang = getLang();
  const name = (id: string) => stopLabel(data, id, lang);
  return (
    <div class="board-direction">
      <p>
        <RoutePlate number={route.number} size="small" />
        <span>{withBoldParts('plan.heading', { to: name(headsign(heading)), next: name(heading.next) })}</span>
      </p>
      <p class="card-meta">
        {boardsAtPoint(data.stopById.get(ride.boardStopId)!, ride) ? t('plan.boardHere') : t('plan.side', { stop: name(heading.next) })}
      </p>
    </div>
  );
}

interface TripCardProps {
  option: TripOption;
  data: NetworkData;
  fromName: string;
  toName: string;
  select?: Select;
  /** In the detail pane the map is drawn in place, after the rest of the card, so focus reaches it last. */
  inPane?: boolean;
  children?: ComponentChildren;
}

export function TripCard({ option, data, fromName, toName, select, inPane, children }: TripCardProps) {
  const lang = getLang();
  const now = new Date();
  const stop = (id: string) => stopLabel(data, id, lang);
  const routeOf = (id: string) => data.routeById.get(id)!;
  const tripRides = rides(option);
  const meta = [t(`plan.changes.${option.changes}`)];
  if (option.walkMetres > 0) meta.push(t('plan.walking', { distance: distance(option.walkMetres, lang) }));
  meta.push(t('plan.estimate'));

  const row = (s: Step) => {
    if (s.kind === 'walk') {
      const min = walkMinutes(s.metres);
      const ride = tripRides.find((r) => r.boardStopId === s.stopId);
      const to = ride && placed(data.stopById.get(ride.boardStopId)!, rideEnds(data.stopById, ride).board);
      const away = stopDistance(to ?? {}, s.metres, lang);
      const name = s.stopId ? stop(s.stopId) : toName;
      const line = (
        <>
          {withBoldParts('plan.walkTo', { stop: name })}
          {s.stopId && <MapsLink mode="directions" stop={to} name={name} />}
        </>
      );
      return [line, min ? `${away} · ${minutes(min, lang)}` : away] as const;
    }
    if (s.kind === 'board') {
      const ride = tripRides.find((r) => r.boardStopId === s.stopId)!;
      const line = (
        <>
          {withBoldParts('plan.board', { stop: stop(s.stopId) })}
          <BoardDirection data={data} ride={ride} />
          <ApproxMark data={data} ride={ride} end="board" />
        </>
      );
      return [line, timing(routeOf(s.routeId), s.stopId, now)] as const;
    }
    const line = (
      <>
        {withBoldParts(s.kind === 'change' ? 'plan.changeAt' : 'plan.getOff', { stop: stop(s.stopId) })}
        <ApproxMark data={data} ride={tripRides.find((r) => r.alightStopId === s.stopId)!} end="alight" />
      </>
    );
    return [line, s.stops === 1 ? t('plan.stop') : t('plan.stops', { n: number(s.stops, lang) })] as const;
  };

  const fares = tripRides.flatMap((r) => {
    const route = routeOf(r.routeId);
    const fare = fareText(data.network.fares, route.operator, r.stops);
    const label = tripRides.length > 1 ? <RoutePlate number={route.number} /> : <strong>{t('route.fare')}</strong>;
    return fare ? [{ key: rideKey(r), label, ...fare }] : [];
  });
  const studentTexts = [...new Set(fares.map((f) => f.student))];
  const students = studentTexts.flatMap((student) =>
    student ? [{ student, covers: studentTexts.length > 1 ? fares.filter((f) => f.student === student) : [] }] : [],
  );

  const about = aboutText(option, lang);
  const head = (
    <div class="trip-head">
      <RidePlates data={data} rides={tripRides} linked={!select} />
      <div class="trip-time">
        <h3 class="card-title">{selectable(about, tripName(option, data, lang), select)}</h3>
        <p class="card-meta">{meta.join(' · ')}</p>
        {select && <p class="card-meta">{withBoldParts('plan.board', { stop: stop(tripRides[0].boardStopId) })}</p>}
      </div>
    </div>
  );
  if (select) return <article class="card">{head}</article>;

  const map = (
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
  );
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
        <div class="trip-fares">
          <p>
            {fares.map((f, i) => (
              <Fragment key={f.key}>
                {i > 0 && ' · '}
                {f.label} {f.fare}
              </Fragment>
            ))}
          </p>
          {students.map(({ student, covers }) => (
            <p key={student} class="card-meta">
              {covers.map((f) => (
                <Fragment key={f.key}>{f.label} </Fragment>
              ))}
              {student}
            </p>
          ))}
        </div>
      )}
      {children}
      <div class="trip-actions">
        {!inPane && map}
        <WrongBus
          report={{
            route: tripRides[0].routeId,
            routes: tripRides.map((r) => routeOf(r.routeId).number),
            trip: { from: fromName, to: toName },
            version: data.network.version,
          }}
        />
        {inPane && map}
      </div>
    </article>
  );
}

interface WalkCardProps {
  metres: number;
  from?: Stop;
  to: Stop;
  select?: Select;
  inPane?: boolean;
  children?: ComponentChildren;
}

export function WalkCard({ metres, from, to, select, inPane, children }: WalkCardProps) {
  const lang = getLang();
  const time = minutes(walkMinutes(metres), lang);
  const name = stopName(to, lang);
  const walkTo = withBoldParts('plan.walkTo', { stop: name });
  const actions = (
    <div class="trip-actions">
      <ShowMap answer={stopAnswer(...(from ? [from, to] : [to]))} title={t('plan.walkTo', { stop: name })} />
    </div>
  );
  if (inPane)
    return (
      <article class="card">
        <h3 class="card-title">{walkTo}</h3>
        <p class="card-meta">{`${time} · ${distance(metres, lang)}`}</p>
        {children}
        {actions}
      </article>
    );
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
        <RideStop kind="walk">{walkTo}</RideStop>
      </RideStrip>
      {children}
      {actions}
    </article>
  );
}
