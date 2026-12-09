import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { t } from '../i18n/t';
import { mostlyApprox } from '../route-labels';
import { href } from '../router';
import type { Route } from '../types';
import { FixStopButton } from '../ui/FixStopButton';
import { ChevronRight, LocationOn } from '../ui/icons';
import { MapsIconLink } from '../ui/MapsLink';
import { HereButton, HereReport } from './HereReport';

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
}

export function RouteStops({ route, data, name }: RouteStopsProps) {
  const [here, setHere] = useState<string | null>(null);
  const quiet = mostlyApprox(route, data.stopById);

  return (
    <>
      <h2 class="list-header" id="route-stops">
        {t('route.stops')}
      </h2>
      {quiet && <p class="list-note">{t('route.mostApprox')}</p>}
      <ol class="list stops" aria-labelledby="route-stops">
        {stopRows(route).map((row) => {
          const stop = 'stopId' in row ? data.stopById.get(row.stopId) : undefined;
          const label = 'stopId' in row ? name(row.stopId) : row.name;
          const unmapped = !stop || stop.approx;
          const note = stop ? stop.approx && !quiet && t('route.approx') : t('route.unlocated');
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
                  <span class="list-item-text">{label}</span>
                  <ChevronRight />
                </a>
              ) : (
                <span class="list-item">
                  <span class="list-item-text">{label}</span>
                </span>
              )}
              {note && (
                <span class="list-item-supporting stop-note" id={`note-${row.key}`}>
                  {note}
                </span>
              )}
              <span class="stop-actions">
                {unmapped ? (
                  <HereButton open={open} onToggle={(o) => setHere(o ? row.key : null)} name={label} />
                ) : (
                  <FixStopButton stop={stop} route={route} data={data} class="icon-btn" label={`${t('fix.button')}: ${label}`}>
                    <LocationOn />
                  </FixStopButton>
                )}
                {stop && <MapsIconLink stop={stop} name={label} />}
              </span>
              {open && <HereReport stopId={stop?.id} name={stop ? stop.name.en : label} route={route} data={data} onSent={() => setHere(null)} />}
            </li>
          );
        })}
      </ol>
    </>
  );
}
