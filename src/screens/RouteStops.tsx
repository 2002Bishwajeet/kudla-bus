import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { t } from '../i18n/t';
import { askOnNextScreen } from '../location';
import { href } from '../router';
import type { Route } from '../types';
import { MapsIconLink } from '../ui/MapsLink';
import { HereReport } from './HereReport';

type StopRow = { key: string; stopId: string } | { key: string; name: string };

function stopRows(route: Route): StopRow[] {
  const gaps = (after: number): StopRow[] =>
    (route.missing ?? []).filter((m) => m.after === after).flatMap((m) => m.names.map((name) => ({ key: `gap-${after}-${name}`, name })));
  return [...gaps(-1), ...route.stopIds.flatMap((stopId, i) => [{ key: `${i}-${stopId}`, stopId }, ...gaps(i)])];
}

interface RouteStopsProps {
  route: Route;
  data: NetworkData;
  name: (stopId: string) => string;
  online: boolean;
}

export function RouteStops({ route, data, name, online }: RouteStopsProps) {
  const [here, setHere] = useState<string | null>(null);
  const hasGaps = !!route.missing || route.stopIds.some((stopId) => data.stopById.get(stopId)?.approx);

  return (
    <>
      <h2 class="list-header" id="route-stops">
        {t('route.stops')}
      </h2>
      {hasGaps && (
        <p id="here-privacy" class="list-note">
          {t('here.privacy')}
        </p>
      )}
      <ol class="list stops" aria-labelledby="route-stops">
        {stopRows(route).map((row) => {
          const stop = 'stopId' in row ? data.stopById.get(row.stopId) : undefined;
          const label = 'stopId' in row ? name(row.stopId) : row.name;
          const note = stop ? stop.approx && t('route.approx') : t('route.unlocated');
          const open = here === row.key;
          return (
            <li key={row.key} class={stop ? stop.approx && 'approx' : 'gap'}>
              {'stopId' in row ? (
                <a
                  class="list-item"
                  href={href({ name: 'plan', params: { to: { kind: 'stop', id: row.stopId } } })}
                  aria-label={t('route.planTo', { stop: label })}
                  aria-describedby={note ? `note-${row.key}` : undefined}
                >
                  <span class="list-item-text">
                    {label}
                    {note && (
                      <span class="list-item-supporting" id={`note-${row.key}`}>
                        {note}
                      </span>
                    )}
                  </span>
                </a>
              ) : (
                <span class="list-item">
                  <span class="list-item-text">
                    {label}
                    <span class="list-item-supporting">{note}</span>
                  </span>
                </span>
              )}
              <span class="stop-actions">
                {note && (
                  <button
                    class="btn-text"
                    type="button"
                    aria-label={`${t('here.button')}: ${label}`}
                    aria-describedby="here-privacy"
                    aria-expanded={open}
                    onClick={() => {
                      if (!open) askOnNextScreen();
                      setHere(open ? null : row.key);
                    }}
                  >
                    {t('here.button')}
                  </button>
                )}
                {stop && <MapsIconLink stop={stop} name={label} />}
              </span>
              {open && <HereReport stop={stop ? stop.name.en : label} route={route} version={data.network.version} online={online} />}
            </li>
          );
        })}
      </ol>
    </>
  );
}
